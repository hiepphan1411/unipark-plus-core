import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ComplaintService } from './complaint.service';
import { ComplaintActionPipe } from './complaint-action.pipe';
import { TaoKhieuNaiDto } from '../dto/tao-khieu-nai.dto';
import { XuLyKhieuNaiDto } from '../dto/xu-ly-khieu-nai.dto';
import {
  ListComplaintsQueryDto,
  PaginationQueryDto,
} from '../dto/reputation-query.dto';
import {
  ComplaintListResponseDto,
  ComplaintResponseDto,
  StaffComplaintListResponseDto,
  StaffComplaintResponseDto,
} from '../dto/complaint-response.dto';
import { ComplaintAction, ComplaintStatus } from '../util/reputation.constants';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { UserRole } from '../../auth/util/auth.constants';

@ApiTags('Reputation - Complaints')
@ApiBearerAuth('access-token')
@Controller('reputation/complaints')
export class ComplaintController {
  constructor(private readonly complaintService: ComplaintService) {}

  @Roles(UserRole.STUDENT, UserRole.LECTURER)
  @Post()
  @ApiOperation({
    summary: 'Gửi khiếu nại vi phạm',
    description:
      'Chỉ khiếu nại sự kiện VIOLATION_* của chính mình, mỗi sự kiện 1 lần. Tạo khiếu nại ' +
      'PENDING và phát WebSocket complaint.new tới màn hình bảo vệ.',
  })
  @ApiCreatedResponse({ type: ComplaintResponseDto })
  @ApiBadRequestResponse({
    description: 'Sự kiện không khiếu nại được hoặc đã khiếu nại.',
  })
  @ApiForbiddenResponse({ description: 'Sự kiện không thuộc về bạn.' })
  create(
    @CurrentUser() user: RequestUser,
    @Body() dto: TaoKhieuNaiDto,
  ): Promise<ComplaintResponseDto> {
    return this.complaintService.createComplaint(user.userId, dto);
  }

  @Roles(UserRole.STUDENT, UserRole.LECTURER)
  @Get('me')
  @ApiOperation({
    summary: 'Lịch sử khiếu nại của tôi',
    description:
      'Khiếu nại đã gửi kèm trạng thái và kết quả xử lý, mới nhất trước.',
  })
  @ApiOkResponse({ type: ComplaintListResponseDto })
  listMine(
    @CurrentUser() user: RequestUser,
    @Query() query: PaginationQueryDto,
  ): Promise<ComplaintListResponseDto> {
    return this.complaintService.listMyComplaints(user.userId, query);
  }

  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @Get()
  @ApiOperation({
    summary: 'Danh sách khiếu nại',
    description:
      'Mặc định trả khiếu nại PENDING (cũ nhất trước) kèm ảnh minh chứng camera. Lọc theo ' +
      'trangThai và nguon (USER / SYSTEM_REVIEW).',
  })
  @ApiOkResponse({ type: StaffComplaintListResponseDto })
  list(
    @Query() query: ListComplaintsQueryDto,
  ): Promise<StaffComplaintListResponseDto> {
    return this.complaintService.listComplaints(query);
  }

  @Roles(UserRole.SECURITY)
  @Patch(':id/accept')
  @ApiOperation({
    summary: 'Bảo vệ chấp nhận khiếu nại',
    description:
      'Chỉ với khiếu nại PENDING. Ghi sự kiện COMPLAINT_ACCEPTED mới hoàn đúng số điểm đã trừ ' +
      '(sự kiện gốc giữ nguyên), gửi thông báo cho người dùng, ghi nhật ký hệ thống.',
  })
  @ApiOkResponse({ type: StaffComplaintResponseDto })
  @ApiBadRequestResponse({
    description: 'Thiếu ketQua hoặc khiếu nại không ở PENDING.',
  })
  accept(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: RequestUser,
    @Body(new ComplaintActionPipe(ComplaintAction.ACCEPT)) dto: XuLyKhieuNaiDto,
  ): Promise<StaffComplaintResponseDto> {
    return this.complaintService.process(
      id,
      user,
      ComplaintAction.ACCEPT,
      dto,
      ComplaintStatus.PENDING,
    );
  }

  @Roles(UserRole.SECURITY)
  @Patch(':id/reject')
  @ApiOperation({
    summary: 'Bảo vệ từ chối khiếu nại',
    description:
      'Chỉ với khiếu nại PENDING, ketQua (lý do) bắt buộc. Gửi thông báo cho người dùng, ghi ' +
      'nhật ký hệ thống.',
  })
  @ApiOkResponse({ type: StaffComplaintResponseDto })
  @ApiBadRequestResponse({
    description: 'Thiếu ketQua hoặc khiếu nại không ở PENDING.',
  })
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: RequestUser,
    @Body(new ComplaintActionPipe(ComplaintAction.REJECT)) dto: XuLyKhieuNaiDto,
  ): Promise<StaffComplaintResponseDto> {
    return this.complaintService.process(
      id,
      user,
      ComplaintAction.REJECT,
      dto,
      ComplaintStatus.PENDING,
    );
  }

  @Roles(UserRole.SECURITY)
  @Patch(':id/escalate')
  @ApiOperation({
    summary: 'Leo thang khiếu nại lên Admin',
    description:
      'PENDING → ESCALATED. Sau bước này bảo vệ không thể accept/reject nữa. Ghi nhật ký hệ thống.',
  })
  @ApiOkResponse({ type: StaffComplaintResponseDto })
  escalate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: RequestUser,
    @Body(new ComplaintActionPipe(ComplaintAction.ESCALATE))
    dto: XuLyKhieuNaiDto,
  ): Promise<StaffComplaintResponseDto> {
    return this.complaintService.process(
      id,
      user,
      ComplaintAction.ESCALATE,
      dto,
      ComplaintStatus.PENDING,
    );
  }

  @Roles(UserRole.ADMIN)
  @Patch(':id/admin-accept')
  @ApiOperation({
    summary: 'Admin chấp nhận khiếu nại leo thang',
    description: 'Như accept nhưng chỉ với khiếu nại ESCALATED.',
  })
  @ApiOkResponse({ type: StaffComplaintResponseDto })
  adminAccept(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: RequestUser,
    @Body(new ComplaintActionPipe(ComplaintAction.ACCEPT)) dto: XuLyKhieuNaiDto,
  ): Promise<StaffComplaintResponseDto> {
    return this.complaintService.process(
      id,
      user,
      ComplaintAction.ACCEPT,
      dto,
      ComplaintStatus.ESCALATED,
    );
  }

  @Roles(UserRole.ADMIN)
  @Patch(':id/admin-reject')
  @ApiOperation({
    summary: 'Admin từ chối khiếu nại leo thang',
    description: 'Như reject nhưng chỉ với khiếu nại ESCALATED.',
  })
  @ApiOkResponse({ type: StaffComplaintResponseDto })
  adminReject(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: RequestUser,
    @Body(new ComplaintActionPipe(ComplaintAction.REJECT)) dto: XuLyKhieuNaiDto,
  ): Promise<StaffComplaintResponseDto> {
    return this.complaintService.process(
      id,
      user,
      ComplaintAction.REJECT,
      dto,
      ComplaintStatus.ESCALATED,
    );
  }
}
