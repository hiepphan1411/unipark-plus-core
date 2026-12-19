import { isServicePackageReferenceError } from '../util/service-package-reference.util';
import {
  BadRequestException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import Decimal from 'decimal.js';
import { DataSource, EntityManager, QueryFailedError } from 'typeorm';
import { VehicleCheckinService } from '../../vehicle-checkin/feature/vehicle-checkin.service';
import { WalletRepository } from '../data-access/wallet.repository';
import { TransactionRepository } from '../data-access/transaction.repository';
import { ServicePackageRepository } from '../data-access/service-package.repository';
import { UserPackageRepository } from '../data-access/user-package.repository';
import { PackageRefundRequestRepository } from '../data-access/package-refund-request.repository';
import { Wallet } from '../data-access/wallet.entity';
import { Transaction } from '../data-access/transaction.entity';
import { ServicePackage } from '../data-access/service-package.entity';
import { UserPackage } from '../data-access/user-package.entity';
import { PackageRefundRequest } from '../data-access/package-refund-request.entity';
import {
  isPackageForRole,
  PAYMENT_MODULE_NAME,
  PaymentMethod,
  PaymentErrorMessage,
  TransactionStatus,
  TransactionType,
  RefundMethod,
  RefundRequestStatus,
  PACKAGE_REFUND_WINDOW_HOURS_TAG,
  PACKAGE_REFUND_ALLOW_IF_USED_TAG,
} from '../util/payment.constants';
import {
  extractReferenceCode,
  generateReferenceCode,
} from '../util/reference-code.util';

import { PAYMENT_POLICY } from '../util/payment-parameters.policy';

import {
  toActivePackageResponseDto,
  toServicePackageResponseDto,
  toTransactionResponseDto,
  toWalletResponseDto,
  toPackageRefundRequestResponseDto,
} from '../util/payment.mapper';
import { TopupDto, TopupResponseDto } from '../dto/topup.dto';
import {
  PackageRefundEligibilityResponseDto,
  PackageRefundRequestResponseDto,
  RequestPackageRefundDto,
} from '../dto/package-refund.dto';
import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import { SepayWebhookPayloadDto } from '../dto/sepay-webhook-payload.dto';
import { WalletResponseDto } from '../dto/wallet-response.dto';
import { ServicePackageResponseDto } from '../dto/service-package-response.dto';
import { ActivePackageResponseDto } from '../dto/active-package-response.dto';
import {
  PaginatedTransactionsResponseDto,
  TransactionResponseDto,
} from '../dto/transaction-response.dto';
import { InsufficientBalanceException } from '../exceptions/insufficient-balance.exception';
import { QrCodeService } from './qr-code.service';
import { WalletGateway } from './wallet.gateway';
import { NotificationService } from '../../notification/feature/notification.service';
import { NotificationType } from '../../notification/util/notification.constants';
import { ReputationService } from '../../reputation/feature/reputation.service';

/** Kết quả 1 lần tự gia hạn - cron dựa vào đây để báo cho user. */
export type AutoRenewResult =
  | {
      status: 'RENEWED';
      packageName: string;
      price: string;
      expiresAt: Date;
    }
  | { status: 'INSUFFICIENT_BALANCE'; packageName: string; price: string }
  | { status: 'PACKAGE_UNAVAILABLE' };

/** Việc phải xong cùng transaction với khoản phí gửi xe (vd: đóng phiên) - ném lỗi là huỷ cả khoản phí. */
export type ParkingFeeCommit = (
  manager: EntityManager,
  transaction: Transaction,
) => Promise<void>;

const REFERENCE_CODE_GENERATION_MAX_ATTEMPTS = 5;

function applyPercentDiscount(price: string, percent: number): Decimal {
  return new Decimal(price)
    .mul(100 - percent)
    .div(100)
    .toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
}

@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly walletRepository: WalletRepository,
    private readonly transactionRepository: TransactionRepository,
    private readonly servicePackageRepository: ServicePackageRepository,
    private readonly userPackageRepository: UserPackageRepository,
    private readonly packageRefundRequestRepository: PackageRefundRequestRepository,
    private readonly qrCodeService: QrCodeService,
    private readonly walletGateway: WalletGateway,
    private readonly configService: ConfigService,
    private readonly systemParametersService: SystemParametersService,
    // VehicleCheckinModule đã import PaymentModule (cần PaymentService để trừ ví/kiểm tra
    // gói) - chiều ngược lại này (PaymentService cần gọi confirmSepayPayment khi webhook khớp
    // mã của 1 phiên gửi xe) tạo circular dependency thật sự, phải dùng forwardRef.
    @Inject(forwardRef(() => VehicleCheckinService))
    private readonly vehicleCheckinService: VehicleCheckinService,
    private readonly notificationService: NotificationService,
    private readonly reputationService: ReputationService,
  ) {}

  ping(): { status: string; module: string } {
    return { status: 'ok', module: PAYMENT_MODULE_NAME };
  }

  // #region Nạp tiền vào ví (SePay)
  /**
   * 4.1 - Tạo yêu cầu nạp tiền: sinh reference_code duy nhất, tạo transaction PENDING,
   * trả về mã VietQR để client hiển thị cho user quét chuyển khoản.
   */
  async createTopupRequest(
    userId: number,
    dto: TopupDto,
  ): Promise<TopupResponseDto> {
    const policy =
      await this.systemParametersService.readPolicy(PAYMENT_POLICY);
    if (
      !Number.isSafeInteger(dto.amount) ||
      dto.amount < policy.minTopupAmount ||
      dto.amount > policy.maxTopupAmount
    ) {
      throw new BadRequestException(
        `Số tiền nạp phải là số nguyên từ ${policy.minTopupAmount} đến ${policy.maxTopupAmount} đồng.`,
      );
    }
    const wallet = await this.walletRepository.findOrCreateByUserId(userId);
    const transaction = await this.createPendingTopupTransaction(
      wallet.id,
      dto.amount,
    );

    const bankAccountNumber = this.configService.getOrThrow<string>(
      'SEPAY_BANK_ACCOUNT_NUMBER',
    );
    const bankBin = this.configService.getOrThrow<string>('SEPAY_BANK_BIN');
    const bankAccountName =
      this.configService.get<string>('SEPAY_BANK_ACCOUNT_NAME') ??
      'UNIPARK PLUS';

    const { qrDataUrl } = await this.qrCodeService.generateVietQr({
      bankBin,
      accountNumber: bankAccountNumber,
      accountName: bankAccountName,
      amount: dto.amount,
      addInfo: transaction.referenceCode!,
    });

    return {
      referenceCode: transaction.referenceCode!,
      amount: dto.amount,
      bankAccountNumber,
      bankAccountName,
      bankBin,
      qrCode: qrDataUrl,
    };
  }

  /**
   * 4.3 - Xử lý webhook SePay: chống trùng lặp qua sepay_transaction_id, đối soát
   * reference_code + số tiền, cộng tiền vào ví trong 1 DB transaction có khóa dòng.
   * Guard xác thực API Key chạy trước ở tầng route - hàm này chỉ xử lý nghiệp vụ.
   */
  async handleSepayWebhook(payload: SepayWebhookPayloadDto): Promise<void> {
    if (payload.transferType !== 'in') {
      this.logger.log(
        `Bỏ qua giao dịch SePay không phải tiền vào: id=${payload.id}, transferType=${payload.transferType}`,
      );
      return;
    }

    const alreadyProcessed =
      await this.transactionRepository.findBySepayTransactionId(payload.id);
    if (alreadyProcessed) {
      this.logger.log(
        `Webhook SePay trùng lặp, bỏ qua: sepayTransactionId=${payload.id}`,
      );
      return;
    }

    const referenceCode = extractReferenceCode(payload.content);
    if (!referenceCode) {
      this.logger.warn(
        `Webhook SePay: không trích xuất được reference_code từ content. payload=${JSON.stringify(payload)}`,
      );
      return;
    }

    const pendingTransaction =
      await this.transactionRepository.findPendingByReferenceCode(
        referenceCode,
      );
    const amountMatches =
      pendingTransaction &&
      new Decimal(pendingTransaction.amount).equals(
        new Decimal(payload.transferAmount),
      );

    if (pendingTransaction && amountMatches) {
      const walletId = pendingTransaction.walletId;
      if (walletId === null) {
        throw new Error('Giao dịch nạp ví/trả nợ phải có ví hợp lệ');
      }
      if (pendingTransaction.type === TransactionType.TOPUP) {
        const { wallet, transaction } = await this.withTransaction(
          async (manager) => {
            const lockedWallet = await this.walletRepository.lockById(
              manager,
              walletId,
            );
            if (!lockedWallet) {
              throw new Error(
                `Wallet ${pendingTransaction.walletId} không tồn tại khi xử lý webhook SePay`,
              );
            }

            lockedWallet.balance = new Decimal(lockedWallet.balance)
              .plus(payload.transferAmount)
              .toFixed(2);
            const savedWallet = await this.walletRepository.save(
              manager,
              lockedWallet,
            );

            pendingTransaction.status = TransactionStatus.SUCCESS;
            pendingTransaction.method = PaymentMethod.BANK_TRANSFER;
            pendingTransaction.sepayTransactionId = String(payload.id);
            pendingTransaction.sepayRawPayload = payload as unknown as Record<
              string,
              unknown
            >;
            const savedTransaction =
              await this.transactionRepository.saveWithManager(
                manager,
                pendingTransaction,
              );

            return { wallet: savedWallet, transaction: savedTransaction };
          },
        );

        this.logger.log(
          `Webhook SePay xử lý TOPUP thành công: referenceCode=${referenceCode} amount=${payload.transferAmount} walletId=${wallet.id}`,
        );
        this.walletGateway.emitWalletUpdate(wallet.userId, wallet, transaction);
        this.notifyTopupSuccess(
          wallet.userId,
          payload.transferAmount,
          wallet.balance,
        );
        return;
      }

      if (pendingTransaction.type === TransactionType.PARKING_FEE) {
        const { wallet, transaction } = await this.withTransaction(
          async (manager) => {
            const wallet = await this.walletRepository.findById(walletId);
            if (!wallet) {
              throw new Error(
                `Wallet ${pendingTransaction.walletId} không tồn tại khi xử lý webhook SePay`,
              );
            }

            pendingTransaction.status = TransactionStatus.SUCCESS;
            pendingTransaction.method = PaymentMethod.BANK_TRANSFER;
            pendingTransaction.sepayTransactionId = String(payload.id);
            pendingTransaction.sepayRawPayload = payload as unknown as Record<
              string,
              unknown
            >;
            const savedTransaction =
              await this.transactionRepository.saveWithManager(
                manager,
                pendingTransaction,
              );

            return { wallet, transaction: savedTransaction };
          },
        );

        this.logger.log(
          `Webhook SePay xử lý trả nợ PARKING_FEE thành công: referenceCode=${referenceCode} amount=${payload.transferAmount} transactionId=${transaction.id}`,
        );
        this.walletGateway.emitWalletUpdate(wallet.userId, wallet, transaction);
        return;
      }
    }

    // Không khớp giao dịch TOPUP/PARKING_FEE nào - thử xem có phải khách vãng lai đang trả phí gửi xe
    // qua QR checkout không (ParkingSession.paymentReferenceCode, xem confirmSepayPayment).
    const confirmed = await this.vehicleCheckinService
      .confirmSepayPayment(referenceCode, payload.transferAmount, payload)
      .catch(async (error: unknown) => {
        // Concurrent deliveries with the same provider ID can reach different
        // sessions. Only swallow the unique conflict when that ID really exists.
        if (
          error instanceof QueryFailedError &&
          (error.driverError as { code?: string }).code === '23505' &&
          (await this.transactionRepository.findBySepayTransactionId(
            payload.id,
          ))
        )
          return true;
        throw error;
      });
    if (!confirmed) {
      this.logger.warn(
        `Webhook SePay: không tìm thấy giao dịch/phiên PENDING khớp referenceCode=${referenceCode} amount=${payload.transferAmount}. payload=${JSON.stringify(payload)}`,
      );
    }
  }

  /**
   * Luồng dev test: giả lập chính xác hành vi webhook SePay (dùng lại handleSepayWebhook)
   * để không cần chuyển khoản ngân hàng thật khi phát triển/test cục bộ. Chặn ở production.
   */
  async simulateTopupWebhook(
    userId: number,
    referenceCode: string,
  ): Promise<{ status: string }> {
    if (this.configService.get<string>('NODE_ENV') === 'production') {
      throw new ForbiddenException(PaymentErrorMessage.SIMULATION_NOT_ALLOWED);
    }

    const wallet = await this.walletRepository.findOrCreateByUserId(userId);
    const pendingTransaction =
      await this.transactionRepository.findPendingTopupByReferenceCode(
        referenceCode,
      );
    if (!pendingTransaction || pendingTransaction.walletId !== wallet.id) {
      throw new NotFoundException(PaymentErrorMessage.TRANSACTION_NOT_FOUND);
    }

    const fakePayload = Object.assign(new SepayWebhookPayloadDto(), {
      id: Date.now() + Math.floor(Math.random() * 1000),
      gateway: 'DevSandbox',
      transactionDate: new Date().toISOString(),
      accountNumber:
        this.configService.get<string>('SEPAY_BANK_ACCOUNT_NUMBER') ??
        '0000000000',
      code: null,
      content: `DEV SIMULATE ${referenceCode}`,
      transferType: 'in' as const,
      transferAmount: Number(pendingTransaction.amount),
      accumulated: 0,
      subAccount: null,
      referenceCode: null,
      description:
        'Giao dịch giả lập cho môi trường dev, không phải chuyển khoản SePay thật.',
    });

    await this.handleSepayWebhook(fakePayload);
    return { status: 'ok' };
  }
  // #endregion

  // #region Trừ ví
  /**
   * 4.2 - Trừ tiền khi checkout. Được VehicleCheckinModule gọi nội bộ (function call trong
   * cùng process), KHÔNG qua SePay: tiền đã nằm sẵn trong ví UniPark+ từ bước nạp tiền.
   *
   * `onCommit` chạy trong CÙNG transaction với lần trừ ví (đóng phiên gửi xe): đóng phiên lỗi
   * thì tiền cũng được hoàn tác, không có cảnh trừ ví xong mà phiên vẫn mở rồi quẹt lại bị
   * trừ lần hai. Thông báo số dư mới chỉ gửi sau khi transaction đã commit.
   */
  async deductFromWallet(
    userId: number,
    amount: number | string,
    onCommit?: ParkingFeeCommit,
  ): Promise<TransactionResponseDto> {
    const { wallet, transaction } = await this.debitWallet(
      userId,
      new Decimal(amount),
      TransactionType.PARKING_FEE,
      onCommit,
    );
    this.walletGateway.emitWalletUpdate(userId, wallet, transaction);
    return toTransactionResponseDto(transaction);
  }
  // #endregion

  // #region Gói tháng
  /**
   * 4.4 - Mua gói tháng bằng số dư ví (tương tự deductFromWallet, gọi qua endpoint công khai).
   * Mỗi lần gọi thành công tạo thêm 1 bản ghi UserPackage mới (không gộp với gói cũ) - user có
   * thể sở hữu nhiều gói cùng lúc, cộng dồn thời hạn thay vì nối dài 1 gói duy nhất.
   */
  async purchasePackage(
    userId: number,
    packageId: number,
    role?: string,
  ): Promise<TransactionResponseDto> {
    const servicePackage =
      await this.servicePackageRepository.findActiveById(packageId);
    if (!servicePackage) {
      throw new NotFoundException(PaymentErrorMessage.PACKAGE_NOT_FOUND);
    }
    if (role && !isPackageForRole(servicePackage.targetRole, role)) {
      throw new ForbiddenException(PaymentErrorMessage.PACKAGE_NOT_FOR_ROLE);
    }

    const { transaction } = await this.debitAndStackPackage(
      userId,
      servicePackage,
    ).catch((error: unknown) => {
      // debitWallet has already rolled back the wallet and transaction at this point.
      if (isServicePackageReferenceError(error, true))
        throw new NotFoundException(PaymentErrorMessage.PACKAGE_NOT_FOUND);
      throw error;
    });
    return toTransactionResponseDto(transaction);
  }

  /**
   * Cron tự gia hạn gọi: mua lại đúng gói vừa hết hạn từ ví. Không kiểm tra vai trò - user đã
   * mua được gói này trước đó. Không throw với các lỗi nghiệp vụ dự kiến để cron xử lý tiếp
   * các user khác; trả kết quả để cron báo cho user.
   */
  async autoRenewPackage(
    userId: number,
    packageId: number,
  ): Promise<AutoRenewResult> {
    const servicePackage =
      await this.servicePackageRepository.findActiveById(packageId);
    if (!servicePackage) {
      return { status: 'PACKAGE_UNAVAILABLE' };
    }
    try {
      const { userPackage } = await this.debitAndStackPackage(
        userId,
        servicePackage,
      );
      return {
        status: 'RENEWED',
        packageName: servicePackage.name,
        price: userPackage.pricePaid ?? servicePackage.price,
        expiresAt: userPackage.expiresAt,
      };
    } catch (error) {
      if (isServicePackageReferenceError(error, true))
        return { status: 'PACKAGE_UNAVAILABLE' };
      if (error instanceof InsufficientBalanceException) {
        return {
          status: 'INSUFFICIENT_BALANCE',
          packageName: servicePackage.name,
          price: servicePackage.price,
        };
      }
      throw error;
    }
  }

  /**
   * Trừ tiền + tạo UserPackage trong CÙNG transaction (debitWallet đã khoá dòng ví). Cộng dồn:
   * còn gói thì gói mới bắt đầu từ hạn xa nhất, không chồng lên thời gian đã trả tiền; hết gói
   * thì bắt đầu ngay. Lựa chọn tự gia hạn đi theo gói trước đó (user đã tắt thì vẫn tắt).
   */
  private async debitAndStackPackage(
    userId: number,
    servicePackage: ServicePackage,
  ): Promise<{ transaction: Transaction; userPackage: UserPackage }> {
    let created: UserPackage | undefined;
    const price = await this.packagePriceFor(userId, servicePackage.price);
    const { wallet, transaction } = await this.debitWallet(
      userId,
      price,
      TransactionType.PACKAGE_PURCHASE,
      async (manager, purchaseTransaction) => {
        const now = new Date();
        const latest = await this.userPackageRepository.findLatestWithManager(
          manager,
          userId,
        );
        const startsAt =
          latest && latest.expiresAt > now ? new Date(latest.expiresAt) : now;
        const expiresAt = new Date(startsAt);
        expiresAt.setDate(expiresAt.getDate() + servicePackage.durationDays);

        created = await this.userPackageRepository.createWithManager(manager, {
          userId,
          packageId: servicePackage.id,
          startsAt,
          expiresAt,
          autoRenew: latest?.autoRenew ?? true,
          // Chốt số tiền thực trả: hủy gói sau này hoàn theo số này, Admin đổi giá cũng không ảnh hưởng.
          pricePaid: purchaseTransaction.amount,
          purchaseTransactionId: purchaseTransaction.id,
        });
      },
    );
    this.walletGateway.emitWalletUpdate(userId, wallet, transaction);
    return { transaction, userPackage: created! };
  }

  /**
   * Dùng bởi VehicleCheckinService lúc checkout: user có ÍT NHẤT 1 gói còn hiệu lực thì được
   * miễn phí gửi xe, bất kể mua gói nào/bao nhiêu lần - nhiều gói cộng dồn không bị gộp.
   */
  async hasActivePackage(userId: number): Promise<boolean> {
    return this.userPackageRepository.existsActiveByUserId(userId);
  }

  /** Gói tháng đang được hưởng (hạn xa nhất) - null khi không còn gói nào hiệu lực. */
  async getActivePackage(
    userId: number,
  ): Promise<ActivePackageResponseDto | null> {
    const active = await this.userPackageRepository.findActiveByUserId(userId);
    if (active.length === 0) return null;
    const policy =
      await this.systemParametersService.readPolicy(PAYMENT_POLICY);
    return toActivePackageResponseDto(
      active[0],
      active.length,
      new Date(),
      policy.renewWindowDays,
    );
  }

  /** Bật/tắt tự gia hạn cho các gói còn hạn; không có gói nào thì 404. */
  async setAutoRenew(
    userId: number,
    autoRenew: boolean,
  ): Promise<ActivePackageResponseDto> {
    const affected = await this.userPackageRepository.setAutoRenewForActive(
      userId,
      autoRenew,
    );
    const active = affected > 0 ? await this.getActivePackage(userId) : null;
    if (!active) {
      throw new NotFoundException(PaymentErrorMessage.NO_ACTIVE_PACKAGE);
    }
    return active;
  }
  // #endregion

  // #region Hoàn tiền gói
  async checkPackageRefundEligibility(
    userId: number,
    userPackageId: number,
  ): Promise<PackageRefundEligibilityResponseDto> {
    const userPackage =
      await this.userPackageRepository.findById(userPackageId);
    if (!userPackage || userPackage.userId !== userId) {
      throw new NotFoundException(PaymentErrorMessage.USER_PACKAGE_NOT_FOUND);
    }

    const deadline = await this.resolveRefundDeadline(userPackage);
    // Hoàn đúng số đã trả lúc mua; bản ghi cũ chưa có price_paid thì lấy giá gói hiện tại.
    const amount = Number(
      userPackage.pricePaid ?? userPackage.servicePackage?.price ?? 0,
    );
    const reason = await this.resolveRefundIneligibilityReason(
      userId,
      userPackage,
      deadline,
    );
    return { eligible: !reason, reason, amount, deadline };
  }

  async requestPackageRefund(
    userId: number,
    userPackageId: number,
    dto: RequestPackageRefundDto,
  ): Promise<PackageRefundRequestResponseDto> {
    if (dto.refundMethod !== RefundMethod.WALLET) {
      throw new BadRequestException('Chỉ hỗ trợ hoàn tiền vào ví UniPark+');
    }

    const { wallet, transaction, refund } = await this.withTransaction(
      async (manager) => {
        // Cùng thứ tự khóa với mua gói: ví trước, gói sau.
        const wallet = await this.walletRepository.lockByUserId(
          manager,
          userId,
        );
        if (!wallet) {
          throw new NotFoundException(PaymentErrorMessage.WALLET_NOT_FOUND);
        }
        const userPackage = await this.userPackageRepository.lockById(
          manager,
          userPackageId,
          userId,
        );
        if (!userPackage) {
          throw new NotFoundException(
            PaymentErrorMessage.USER_PACKAGE_NOT_FOUND,
          );
        }
        const servicePackage = await manager.findOneBy(ServicePackage, {
          id: userPackage.packageId,
        });
        if (!servicePackage) {
          throw new NotFoundException(PaymentErrorMessage.PACKAGE_NOT_FOUND);
        }
        userPackage.servicePackage = servicePackage;

        const deadline = await this.resolveRefundDeadline(userPackage, manager);
        const reason = await this.resolveRefundIneligibilityReason(
          userId,
          userPackage,
          deadline,
          manager,
        );
        if (reason) {
          throw new UnprocessableEntityException(reason);
        }

        const amount = new Decimal(
          userPackage.pricePaid ?? servicePackage.price,
        );
        wallet.balance = new Decimal(wallet.balance).plus(amount).toFixed(2);
        const savedWallet = await this.walletRepository.save(manager, wallet);
        const transaction = await this.transactionRepository.createWithManager(
          manager,
          {
            walletId: wallet.id,
            userId,
            amount: amount.toFixed(2),
            type: TransactionType.REFUND,
            status: TransactionStatus.SUCCESS,
            referenceCode: null,
            method: PaymentMethod.WALLET,
          },
        );

        const processedAt = new Date();
        userPackage.refundedAt = processedAt;
        userPackage.autoRenew = false;
        await this.userPackageRepository.saveWithManager(manager, userPackage);
        const request = Object.assign(new PackageRefundRequest(), {
          userPackageId: userPackage.id,
          userId,
          amount: amount.toFixed(2),
          refundMethod: RefundMethod.WALLET,
          status: RefundRequestStatus.COMPLETED,
          transactionId: transaction.id,
          processedAt,
        });
        const refund =
          await this.packageRefundRequestRepository.saveWithManager(
            manager,
            request,
          );
        refund.userPackage = userPackage;
        return { wallet: savedWallet, transaction, refund };
      },
    );

    // Tiền đã commit: sự cố socket không được biến lần hoàn thành công thành lỗi để client thử lại.
    try {
      this.walletGateway.emitWalletUpdate(userId, wallet, transaction);
    } catch (error) {
      this.logger.warn('Không phát được cập nhật ví sau khi hoàn tiền', error);
    }
    return toPackageRefundRequestResponseDto(refund);
  }

  listMyRefundRequests(
    userId: number,
  ): Promise<PackageRefundRequestResponseDto[]> {
    return this.packageRefundRequestRepository
      .findByUserId(userId)
      .then((rows) => rows.map(toPackageRefundRequestResponseDto));
  }

  private async resolveRefundDeadline(
    userPackage: UserPackage,
    manager?: EntityManager,
  ): Promise<Date> {
    const windowHours = await this.systemParametersService.getNumber(
      PACKAGE_REFUND_WINDOW_HOURS_TAG,
      48,
      manager,
    );
    return new Date(
      userPackage.purchasedAt.getTime() + windowHours * 60 * 60 * 1000,
    );
  }

  /** undefined = đủ điều kiện hoàn tiền; ngược lại trả đúng lý do không đủ điều kiện. */
  private async resolveRefundIneligibilityReason(
    userId: number,
    userPackage: UserPackage,
    deadline: Date,
    manager?: EntityManager,
  ): Promise<string | undefined> {
    if (userPackage.refundedAt) {
      return PaymentErrorMessage.PACKAGE_ALREADY_REFUNDED;
    }
    // Hủy gói đã hoàn phần còn lại về ví - cho hoàn thêm lần nữa là hoàn trùng tiền.
    if (userPackage.cancelledAt) {
      return PaymentErrorMessage.PACKAGE_ALREADY_CANCELLED;
    }
    const latest = await this.userPackageRepository.findLatestByUserId(
      userId,
      manager,
    );
    if (latest && latest.id !== userPackage.id) {
      return PaymentErrorMessage.PACKAGE_REFUND_NOT_LATEST;
    }

    if (new Date() > deadline) {
      return PaymentErrorMessage.PACKAGE_REFUND_WINDOW_EXPIRED;
    }

    const allowIfUsed = await this.systemParametersService.getBoolean(
      PACKAGE_REFUND_ALLOW_IF_USED_TAG,
      false,
      manager,
    );
    if (!allowIfUsed) {
      const windowStart = userPackage.startsAt ?? userPackage.purchasedAt;
      const used = await this.vehicleCheckinService.hasUsedActivePackageBetween(
        userId,
        windowStart,
        userPackage.expiresAt,
        manager,
      );
      if (used) {
        return PaymentErrorMessage.PACKAGE_REFUND_ALREADY_USED;
      }
    }

    return undefined;
  }
  // #endregion

  // #region Phí gửi xe, ghi nợ
  /**
   * Sinh QR SePay cho phí gửi xe khi checkout khách vãng lai - không tạo Wallet/Transaction
   * nào vì khách chưa có tài khoản, addInfo dùng thẳng paymentReferenceCode của ParkingSession
   * (xem VehicleCheckinService.confirmSepayPayment đối soát khi webhook về).
   */
  async generateParkingFeeQr(
    amount: number,
    referenceCode: string,
  ): Promise<{ qrDataUrl: string; emvPayload: string }> {
    const bankAccountNumber = this.configService.getOrThrow<string>(
      'SEPAY_BANK_ACCOUNT_NUMBER',
    );
    const bankBin = this.configService.getOrThrow<string>('SEPAY_BANK_BIN');
    const bankAccountName =
      this.configService.get<string>('SEPAY_BANK_ACCOUNT_NAME') ??
      'UNIPARK PLUS';

    return this.qrCodeService.generateVietQr({
      bankBin,
      accountNumber: bankAccountNumber,
      accountName: bankAccountName,
      amount,
      addInfo: referenceCode,
    });
  }

  /**
   * Ghi nợ phí gửi xe khi khách đã đăng ký nhưng ví không đủ tiền: tạo 1 Transaction PENDING
   * gắn với ví của họ, KHÔNG trừ balance - chỉ ghi nhận để xem lại sau (chưa có cơ chế tự
   * động thu hồi ở lần nạp tiếp theo).
   */
  /** Ghi nợ phí gửi xe. `onCommit` giống deductFromWallet: khoản nợ và việc đóng phiên cùng thành công hoặc cùng huỷ. */
  async recordUnpaidParkingFee(
    userId: number,
    amount: number,
    onCommit?: ParkingFeeCommit,
  ): Promise<TransactionResponseDto> {
    const wallet = await this.walletRepository.findOrCreateByUserId(userId);
    const data: Partial<Transaction> = {
      walletId: wallet.id,
      userId,
      amount: amount.toFixed(2),
      type: TransactionType.PARKING_FEE,
      status: TransactionStatus.PENDING,
      referenceCode: null,
      method: PaymentMethod.WALLET,
    };
    const transaction = onCommit
      ? await this.withTransaction(async (manager) => {
          const created = await this.transactionRepository.createWithManager(
            manager,
            data,
          );
          await onCommit(manager, created);
          return created;
        })
      : await this.transactionRepository.create(data);
    return toTransactionResponseDto(transaction);
  }

  async getOutstandingParkingDebt(userId: number): Promise<number> {
    const row = await this.dataSource
      .getRepository(Transaction)
      .createQueryBuilder('t')
      .select('COALESCE(SUM(t.amount), 0)', 'total')
      .where('t.userId = :userId', { userId })
      .andWhere('t.type = :type', { type: TransactionType.PARKING_FEE })
      .andWhere('t.status = :status', { status: TransactionStatus.PENDING })
      .getRawOne<{ total: string }>();
    return Number(row?.total ?? 0);
  }

  async payParkingFeeDebt(
    userId: number,
    transactionId: number,
  ): Promise<TransactionResponseDto> {
    await this.walletRepository.findOrCreateByUserId(userId);

    const { wallet, transaction } = await this.withTransaction(
      async (manager) => {
        const wallet = await this.walletRepository.lockByUserId(
          manager,
          userId,
        );
        if (!wallet) {
          throw new Error(`Wallet not found for user ${userId}`);
        }

        const transaction = await manager.findOne(Transaction, {
          where: { id: transactionId },
          lock: { mode: 'pessimistic_write' },
        });

        if (!transaction || transaction.walletId !== wallet.id) {
          throw new NotFoundException(
            PaymentErrorMessage.TRANSACTION_NOT_FOUND,
          );
        }
        if (
          transaction.type !== TransactionType.PARKING_FEE ||
          transaction.status !== TransactionStatus.PENDING
        ) {
          throw new UnprocessableEntityException(
            'Khoản phí gửi xe này không ở trạng thái chờ thanh toán',
          );
        }

        const amount = new Decimal(transaction.amount);
        const currentBalance = new Decimal(wallet.balance);
        if (currentBalance.lessThan(amount)) {
          throw new InsufficientBalanceException();
        }

        wallet.balance = currentBalance.minus(amount).toFixed(2);
        const savedWallet = await this.walletRepository.save(manager, wallet);

        transaction.status = TransactionStatus.SUCCESS;
        transaction.method = PaymentMethod.WALLET;
        const savedTransaction =
          await this.transactionRepository.saveWithManager(
            manager,
            transaction,
          );

        return { wallet: savedWallet, transaction: savedTransaction };
      },
    );

    this.walletGateway.emitWalletUpdate(userId, wallet, transaction);
    return toTransactionResponseDto(transaction);
  }

  async generateParkingFeeDebtQr(
    userId: number,
    transactionId: number,
  ): Promise<TopupResponseDto & { transactionId: number }> {
    const wallet = await this.walletRepository.findOrCreateByUserId(userId);
    const transaction =
      await this.transactionRepository.findById(transactionId);
    if (!transaction || transaction.walletId !== wallet.id) {
      throw new NotFoundException(PaymentErrorMessage.TRANSACTION_NOT_FOUND);
    }
    if (
      transaction.type !== TransactionType.PARKING_FEE ||
      transaction.status !== TransactionStatus.PENDING
    ) {
      throw new UnprocessableEntityException(
        'Khoản phí gửi xe này không ở trạng thái chờ thanh toán',
      );
    }

    if (!transaction.referenceCode) {
      transaction.referenceCode = generateReferenceCode();
      await this.transactionRepository.save(transaction);
    }

    const bankAccountNumber = this.configService.getOrThrow<string>(
      'SEPAY_BANK_ACCOUNT_NUMBER',
    );
    const bankBin = this.configService.getOrThrow<string>('SEPAY_BANK_BIN');
    const bankAccountName =
      this.configService.get<string>('SEPAY_BANK_ACCOUNT_NAME') ??
      'UNIPARK PLUS';

    const amount = Number(transaction.amount);
    const { qrDataUrl } = await this.qrCodeService.generateVietQr({
      bankBin,
      accountNumber: bankAccountNumber,
      accountName: bankAccountName,
      amount,
      addInfo: transaction.referenceCode,
    });

    return {
      transactionId: transaction.id,
      referenceCode: transaction.referenceCode,
      amount,
      bankAccountNumber,
      bankAccountName,
      bankBin,
      qrCode: qrDataUrl,
    };
  }
  // #endregion

  // #region Danh sách gói
  /** Danh mục gói dịch vụ đang mở bán - dùng ở bước mời mua gói khi đăng ký và màn Ví. */
  async listActivePackages(
    role?: string,
    userId?: number,
  ): Promise<ServicePackageResponseDto[]> {
    const [packages, benefits] = await Promise.all([
      this.servicePackageRepository.findAllActive(),
      userId ? this.reputationService.getBenefits(userId) : null,
    ]);
    const discountPercent = benefits?.packageDiscountPercent ?? 0;
    return packages
      .filter((p) => isPackageForRole(p.targetRole, role))
      .map((p) => ({
        ...toServicePackageResponseDto(p),
        discountPercent,
        finalPrice: applyPercentDiscount(p.price, discountPercent).toFixed(2),
      }));
  }

  private async packagePriceFor(
    userId: number,
    listPrice: string,
  ): Promise<Decimal> {
    const benefits = await this.reputationService.getBenefits(userId);
    return applyPercentDiscount(listPrice, benefits.packageDiscountPercent);
  }
  // #endregion

  // #region Dev: đặt số dư
  /**
   * CHỈ DÙNG KHI DEV (trang test luồng gửi xe): đặt thẳng số dư ví của 1 user để dựng tình huống
   * đủ/thiếu tiền. Không tạo giao dịch nên không lẫn vào lịch sử thật; controller chặn production.
   */
  async devSetBalance(
    userId: number,
    balance: number,
  ): Promise<WalletResponseDto> {
    await this.walletRepository.findOrCreateByUserId(userId);
    const wallet = await this.withTransaction(async (manager) => {
      const locked = await this.walletRepository.lockByUserId(manager, userId);
      if (!locked) {
        throw new NotFoundException(PaymentErrorMessage.WALLET_NOT_FOUND);
      }
      const before = locked.balance;
      locked.balance = new Decimal(balance).toFixed(2);
      this.logger.warn(
        `[DEV] Đặt số dư ví userId=${userId}: ${before} -> ${locked.balance}`,
      );
      return this.walletRepository.save(manager, locked);
    });
    return toWalletResponseDto(wallet);
  }
  // #endregion

  // #region Gói của người dùng
  /** Mọi gói user đã mua (kể cả hết hạn), mới nhất trước - trang test luồng của dev. */
  async listUserPackages(userId: number): Promise<
    {
      id: number;
      packageId: number;
      name: string;
      startsAt: Date;
      expiresAt: Date;
      autoRenew: boolean;
      active: boolean;
    }[]
  > {
    const now = new Date();
    const records = await this.userPackageRepository.findRecentByUserId(userId);
    return records.map((record) => ({
      id: record.id,
      packageId: record.packageId,
      name: record.servicePackage?.name ?? '',
      startsAt: record.startsAt ?? record.purchasedAt,
      expiresAt: record.expiresAt,
      autoRenew: record.autoRenew,
      active: record.expiresAt > now,
    }));
  }
  // #endregion

  // #region Thông báo nạp tiền
  /** Push + in-app + WebSocket; không await để webhook SePay trả 200 ngay (send tự nuốt lỗi). */
  private notifyTopupSuccess(
    userId: number,
    amount: number,
    balance: string,
  ): void {
    void this.notificationService.send({
      userId,
      type: NotificationType.PAYMENT_TOPUP_SUCCESS,
      title: 'Nạp tiền thành công',
      body: `Ví đã được cộng ${formatVnd(amount)}. Số dư hiện tại: ${formatVnd(balance)}.`,
      data: { amount: String(amount), balance },
    });
  }
  // #endregion

  // #region Dev: giả lập chuyển khoản
  /**
   * CHỈ DÙNG KHI DEV (trang "Test nạp tiền" của web): giả lập SePay gọi webhook cho 1 yêu cầu nạp,
   * cho chỉnh số tiền chuyển (test lệch tiền) và id giao dịch SePay (gửi lại cùng id = test chống
   * trùng). Đi qua ĐÚNG handleSepayWebhook như webhook thật; controller chặn production.
   */
  async devSimulateTransfer(
    referenceCode: string,
    options: { transferAmount?: number; sepayTransactionId?: number },
  ) {
    const transaction =
      await this.transactionRepository.findByReferenceCode(referenceCode);
    if (!transaction) {
      throw new NotFoundException(PaymentErrorMessage.TRANSACTION_NOT_FOUND);
    }
    const sepayTransactionId =
      options.sepayTransactionId ??
      Date.now() + Math.floor(Math.random() * 1000);
    const transferAmount = options.transferAmount ?? Number(transaction.amount);

    await this.handleSepayWebhook(
      Object.assign(new SepayWebhookPayloadDto(), {
        id: sepayTransactionId,
        gateway: 'DevSandbox',
        transactionDate: new Date().toISOString(),
        accountNumber:
          this.configService.get<string>('SEPAY_BANK_ACCOUNT_NUMBER') ??
          '0000000000',
        code: null,
        content: `DEV SIMULATE ${referenceCode}`,
        transferType: 'in' as const,
        transferAmount,
        accumulated: 0,
        subAccount: null,
        referenceCode: null,
        description: 'Giả lập từ trang Test nạp tiền (dev).',
      }),
    );

    const after =
      await this.transactionRepository.findByReferenceCode(referenceCode);
    return {
      sepayTransactionId,
      transferAmount,
      transaction: after ? toTransactionResponseDto(after) : null,
    };
  }

  /** Trạng thái 1 yêu cầu nạp - trang test tải lại khi mất kết nối realtime. */
  async devGetTopup(referenceCode: string): Promise<TransactionResponseDto> {
    const transaction =
      await this.transactionRepository.findByReferenceCode(referenceCode);
    if (!transaction) {
      throw new NotFoundException(PaymentErrorMessage.TRANSACTION_NOT_FOUND);
    }
    return toTransactionResponseDto(transaction);
  }
  // #endregion

  // #region Ví, lịch sử giao dịch
  async getWallet(userId: number): Promise<WalletResponseDto> {
    const wallet = await this.walletRepository.findOrCreateByUserId(userId);
    return toWalletResponseDto(wallet);
  }

  async getTransactionHistory(
    userId: number,
    page: number = 1,
    limit: number = 10,
  ): Promise<PaginatedTransactionsResponseDto> {
    const wallet = await this.walletRepository.findOrCreateByUserId(userId);
    const [items, total] =
      await this.transactionRepository.findByWalletIdPaginated(
        wallet.id,
        page,
        limit,
      );
    return { items: items.map(toTransactionResponseDto), page, limit, total };
  }

  async getAllTransactions(page: number = 1, limit: number = 10): Promise<any> {
    const [items, total] = await this.transactionRepository.findAllPaginated(
      page,
      limit,
    );
    return {
      items: items.map(toTransactionResponseDto),
      page,
      limit,
      total,
    };
  }
  // #endregion

  // #region Hàm phụ ghi ví, transaction
  // Logic dùng chung cho trừ ví checkout (4.2) và mua gói (4.4): khóa dòng ví bằng
  // SELECT ... FOR UPDATE trong 1 DB transaction, kiểm tra đủ số dư rồi mới trừ - không
  // tách rời bước kiểm tra và bước trừ để tránh race condition.
  private async debitWallet(
    userId: number,
    amount: Decimal,
    type: TransactionType,
    afterDebit?: (
      manager: EntityManager,
      transaction: Transaction,
    ) => Promise<void>,
  ): Promise<{ wallet: Wallet; transaction: Transaction }> {
    await this.walletRepository.findOrCreateByUserId(userId);

    return this.withTransaction(async (manager) => {
      const wallet = await this.walletRepository.lockByUserId(manager, userId);
      if (!wallet) {
        throw new Error(`Wallet not found for user ${userId}`);
      }

      const currentBalance = new Decimal(wallet.balance);
      if (currentBalance.lessThan(amount)) {
        this.logger.warn(
          `deductFromWallet thất bại do không đủ số dư: userId=${userId} cần=${amount.toFixed(2)} hiện có=${wallet.balance}`,
        );
        throw new InsufficientBalanceException();
      }

      wallet.balance = currentBalance.minus(amount).toFixed(2);
      const savedWallet = await this.walletRepository.save(manager, wallet);

      const transaction = await this.transactionRepository.createWithManager(
        manager,
        {
          walletId: wallet.id,
          userId,
          amount: amount.toFixed(2),
          type,
          status: TransactionStatus.SUCCESS,
          referenceCode: null,
          method: PaymentMethod.WALLET,
        },
      );

      if (afterDebit) {
        await afterDebit(manager, transaction);
      }

      return { wallet: savedWallet, transaction };
    });
  }

  private async createPendingTopupTransaction(
    walletId: number,
    amount: number,
  ): Promise<Transaction> {
    for (
      let attempt = 1;
      attempt <= REFERENCE_CODE_GENERATION_MAX_ATTEMPTS;
      attempt++
    ) {
      const referenceCode = generateReferenceCode();
      try {
        return await this.transactionRepository.create({
          walletId,
          amount: amount.toFixed(2),
          type: TransactionType.TOPUP,
          status: TransactionStatus.PENDING,
          referenceCode,
        });
      } catch (error) {
        if (attempt === REFERENCE_CODE_GENERATION_MAX_ATTEMPTS) {
          throw error;
        }
        // Trùng reference_code (vi phạm unique constraint) - cực hiếm, thử lại với mã mới.
      }
    }
    throw new Error('Failed to generate a unique reference code');
  }

  private async withTransaction<T>(
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      const result = await work(queryRunner.manager);
      await queryRunner.commitTransaction();
      return result;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
  // #endregion
}

function formatVnd(amount: number | string): string {
  return `${Number(amount).toLocaleString('vi-VN')}đ`;
}
