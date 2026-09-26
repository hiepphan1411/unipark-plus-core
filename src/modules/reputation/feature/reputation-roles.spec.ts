/* eslint-disable @typescript-eslint/unbound-method -- chỉ đọc metadata của handler, không gọi */
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { IS_PUBLIC_KEY } from '../../../common/decorators/public.decorator';
import { UserRole } from '../../auth/util/auth.constants';
import { ReputationController } from './reputation.controller';
import { ComplaintController } from './complaint.controller';
import { InternalApiKeyGuard } from './internal-api-key.guard';

// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
function check(controller: Function, handler: Function, role: UserRole) {
  const guard = new RolesGuard(new Reflector());
  const context = {
    getHandler: () => handler,
    getClass: () => controller,
    switchToHttp: () => ({
      getRequest: () => ({ user: { userId: 1, role } }),
    }),
  } as unknown as ExecutionContext;
  return () => guard.canActivate(context);
}

describe('Phân quyền ReputationModule', () => {
  const rep = ReputationController.prototype;
  const cmp = ComplaintController.prototype;

  it('webhook: bỏ qua JWT nhưng bắt buộc InternalApiKeyGuard', () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, rep.handleViolationWebhook)).toBe(
      true,
    );
    expect(
      Reflect.getMetadata(GUARDS_METADATA, rep.handleViolationWebhook),
    ).toContain(InternalApiKeyGuard);
  });

  it.each([UserRole.STUDENT, UserRole.LECTURER, UserRole.SECURITY])(
    'GET /reputation/admin/events: %s → 403',
    (role) => {
      expect(check(ReputationController, rep.listAllEvents, role)).toThrow(
        ForbiddenException,
      );
    },
  );

  it('GET /reputation/admin/events: ADMIN được phép', () => {
    expect(
      check(ReputationController, rep.listAllEvents, UserRole.ADMIN)(),
    ).toBe(true);
  });

  it('GET /reputation/admin/users/:userId/score chỉ ADMIN', () => {
    expect(
      check(ReputationController, rep.getUserScore, UserRole.STUDENT),
    ).toThrow(ForbiddenException);
    expect(
      check(ReputationController, rep.getUserScore, UserRole.ADMIN)(),
    ).toBe(true);
  });

  it('SV/GV xem điểm và gửi khiếu nại, bảo vệ thì không', () => {
    for (const handler of [rep.getMySummary, rep.getMyHistory]) {
      expect(check(ReputationController, handler, UserRole.STUDENT)()).toBe(
        true,
      );
      expect(check(ReputationController, handler, UserRole.LECTURER)()).toBe(
        true,
      );
    }
    expect(check(ComplaintController, cmp.create, UserRole.STUDENT)()).toBe(
      true,
    );
    expect(check(ComplaintController, cmp.create, UserRole.SECURITY)).toThrow(
      ForbiddenException,
    );
  });

  it('accept/reject/escalate chỉ Bảo vệ', () => {
    for (const handler of [cmp.accept, cmp.reject, cmp.escalate]) {
      expect(check(ComplaintController, handler, UserRole.SECURITY)()).toBe(
        true,
      );
      expect(check(ComplaintController, handler, UserRole.STUDENT)).toThrow(
        ForbiddenException,
      );
    }
  });

  it('admin-accept/admin-reject chỉ Admin', () => {
    for (const handler of [cmp.adminAccept, cmp.adminReject]) {
      expect(check(ComplaintController, handler, UserRole.ADMIN)()).toBe(true);
      expect(check(ComplaintController, handler, UserRole.SECURITY)).toThrow(
        ForbiddenException,
      );
    }
  });

  it('danh sách khiếu nại: Bảo vệ/Admin, SV → 403', () => {
    expect(check(ComplaintController, cmp.list, UserRole.SECURITY)()).toBe(
      true,
    );
    expect(check(ComplaintController, cmp.list, UserRole.ADMIN)()).toBe(true);
    expect(check(ComplaintController, cmp.list, UserRole.STUDENT)).toThrow(
      ForbiddenException,
    );
  });
});
