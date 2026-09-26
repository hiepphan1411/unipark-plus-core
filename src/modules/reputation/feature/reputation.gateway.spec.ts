import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Namespace, Socket } from 'socket.io';
import { ReputationGateway } from './reputation.gateway';
import { ReputationComplaint } from '../data-access/reputation-complaint.entity';
import { UserRole } from '../../auth/util/auth.constants';
import {
  ComplaintSource,
  ComplaintStatus,
  REPUTATION_WS_EVENTS,
  REPUTATION_WS_STAFF_ROOM,
} from '../util/reputation.constants';

function buildSocket(token?: string) {
  return {
    handshake: { auth: token ? { token } : {}, query: {}, headers: {} },
    join: jest.fn().mockResolvedValue(undefined),
    disconnect: jest.fn(),
  };
}

describe('ReputationGateway (realtime màn bảo vệ)', () => {
  let gateway: ReputationGateway;
  let jwtService: { verifyAsync: jest.Mock };
  let emitted: { room: string; event: string }[];

  beforeEach(() => {
    emitted = [];
    jwtService = { verifyAsync: jest.fn() };
    gateway = new ReputationGateway(
      jwtService as unknown as JwtService,
      { get: jest.fn().mockReturnValue('secret') } as unknown as ConfigService,
    );
    const server = {
      to: (room: string) => ({
        emit: (event: string) => {
          emitted.push({ room, event });
          return true;
        },
      }),
    };
    Object.assign(gateway, { server: server as unknown as Namespace });
  });

  it.each([UserRole.SECURITY, UserRole.ADMIN])(
    '%s được vào room staff',
    async (role) => {
      jwtService.verifyAsync.mockResolvedValue({ sub: 50, role });
      const socket = buildSocket('token');

      await gateway.handleConnection(socket as unknown as Socket);

      expect(socket.join).toHaveBeenCalledWith(REPUTATION_WS_STAFF_ROOM);
      expect(socket.disconnect).not.toHaveBeenCalled();
    },
  );

  it.each([UserRole.STUDENT, UserRole.LECTURER])(
    '%s bị ngắt - SV/GV dùng push + tải lại khi mở màn',
    async (role) => {
      jwtService.verifyAsync.mockResolvedValue({ sub: 7, role });
      const socket = buildSocket('token');

      await gateway.handleConnection(socket as unknown as Socket);

      expect(socket.disconnect).toHaveBeenCalled();
      expect(socket.join).not.toHaveBeenCalled();
    },
  );

  it('token sai hoặc thiếu → ngắt kết nối', async () => {
    jwtService.verifyAsync.mockRejectedValue(new Error('invalid'));
    const bad = buildSocket('bad');
    const missing = buildSocket();

    await gateway.handleConnection(bad as unknown as Socket);
    await gateway.handleConnection(missing as unknown as Socket);

    expect(bad.disconnect).toHaveBeenCalled();
    expect(missing.disconnect).toHaveBeenCalled();
  });

  it('khiếu nại được xử lý chỉ báo room staff', () => {
    const complaint = Object.assign(new ReputationComplaint(), {
      id: 'c1',
      userId: 7,
      originEventId: 'e1',
      source: ComplaintSource.USER,
      reason: 'x',
      attachmentUrl: null,
      status: ComplaintStatus.ACCEPTED,
      handledBy: 50,
      result: 'ok',
      submittedAt: new Date(),
      handledAt: new Date(),
    });

    gateway.emitComplaintUpdated(complaint);

    expect(emitted).toEqual([
      {
        room: REPUTATION_WS_STAFF_ROOM,
        event: REPUTATION_WS_EVENTS.COMPLAINT_UPDATED,
      },
    ]);
  });
});
