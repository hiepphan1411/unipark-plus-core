import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import Decimal from 'decimal.js';
import { DataSource, EntityManager } from 'typeorm';
import { WalletRepository } from '../data-access/wallet.repository';
import { TransactionRepository } from '../data-access/transaction.repository';
import { ServicePackageRepository } from '../data-access/service-package.repository';
import { Wallet } from '../data-access/wallet.entity';
import { Transaction } from '../data-access/transaction.entity';
import {
  isPackageForRole,
  PAYMENT_MODULE_NAME,
  PaymentErrorMessage,
  TransactionStatus,
  TransactionType,
} from '../util/payment.constants';
import {
  extractReferenceCode,
  generateReferenceCode,
} from '../util/reference-code.util';
import {
  toServicePackageResponseDto,
  toTransactionResponseDto,
  toWalletResponseDto,
} from '../util/payment.mapper';
import { TopupDto, TopupResponseDto } from '../dto/topup.dto';
import { SepayWebhookPayloadDto } from '../dto/sepay-webhook-payload.dto';
import { WalletResponseDto } from '../dto/wallet-response.dto';
import { ServicePackageResponseDto } from '../dto/service-package-response.dto';
import {
  PaginatedTransactionsResponseDto,
  TransactionResponseDto,
} from '../dto/transaction-response.dto';
import { InsufficientBalanceException } from '../exceptions/insufficient-balance.exception';
import { QrCodeService } from './qr-code.service';
import { WalletGateway } from './wallet.gateway';

const REFERENCE_CODE_GENERATION_MAX_ATTEMPTS = 5;

@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly walletRepository: WalletRepository,
    private readonly transactionRepository: TransactionRepository,
    private readonly servicePackageRepository: ServicePackageRepository,
    private readonly qrCodeService: QrCodeService,
    private readonly walletGateway: WalletGateway,
    private readonly configService: ConfigService,
  ) {}

  ping(): { status: string; module: string } {
    return { status: 'ok', module: PAYMENT_MODULE_NAME };
  }

  /**
   * 4.1 - Tạo yêu cầu nạp tiền: sinh reference_code duy nhất, tạo transaction PENDING,
   * trả về mã VietQR để client hiển thị cho user quét chuyển khoản.
   */
  async createTopupRequest(
    userId: number,
    dto: TopupDto,
  ): Promise<TopupResponseDto> {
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
      await this.transactionRepository.findPendingTopupByReferenceCode(
        referenceCode,
      );
    const amountMatches =
      pendingTransaction &&
      new Decimal(pendingTransaction.amount).equals(
        new Decimal(payload.transferAmount),
      );

    if (!pendingTransaction || !amountMatches) {
      this.logger.warn(
        `Webhook SePay: không tìm thấy giao dịch PENDING khớp referenceCode=${referenceCode} amount=${payload.transferAmount}. payload=${JSON.stringify(payload)}`,
      );
      return;
    }

    const { wallet, transaction } = await this.withTransaction(
      async (manager) => {
        const lockedWallet = await this.walletRepository.lockById(
          manager,
          pendingTransaction.walletId,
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
      `Webhook SePay xử lý thành công: referenceCode=${referenceCode} amount=${payload.transferAmount} walletId=${wallet.id}`,
    );
    this.walletGateway.emitWalletUpdate(wallet.userId, wallet, transaction);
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

  /**
   * 4.2 - Trừ tiền khi checkout. Được VehicleCheckinModule gọi nội bộ (function call trong
   * cùng process), KHÔNG qua SePay: tiền đã nằm sẵn trong ví UniPark+ từ bước nạp tiền.
   */
  async deductFromWallet(
    userId: number,
    amount: number | string,
    _sessionId?: number,
  ): Promise<void> {
    const { wallet, transaction } = await this.debitWallet(
      userId,
      new Decimal(amount),
      TransactionType.PARKING_FEE,
    );
    this.walletGateway.emitWalletUpdate(userId, wallet, transaction);
  }

  /** 4.4 - Mua gói tháng bằng số dư ví (tương tự deductFromWallet, gọi qua endpoint công khai). */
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

    const { wallet, transaction } = await this.debitWallet(
      userId,
      new Decimal(servicePackage.price),
      TransactionType.PACKAGE_PURCHASE,
    );
    this.walletGateway.emitWalletUpdate(userId, wallet, transaction);
    return toTransactionResponseDto(transaction);
  }

  /** Danh mục gói dịch vụ đang mở bán - dùng ở bước mời mua gói khi đăng ký và màn Ví. */
  async listActivePackages(
    role?: string,
  ): Promise<ServicePackageResponseDto[]> {
    const packages = await this.servicePackageRepository.findAllActive();
    return packages
      .filter((p) => isPackageForRole(p.targetRole, role))
      .map(toServicePackageResponseDto);
  }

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

  // Logic dùng chung cho trừ ví checkout (4.2) và mua gói (4.4): khóa dòng ví bằng
  // SELECT ... FOR UPDATE trong 1 DB transaction, kiểm tra đủ số dư rồi mới trừ - không
  // tách rời bước kiểm tra và bước trừ để tránh race condition.
  private async debitWallet(
    userId: number,
    amount: Decimal,
    type: TransactionType,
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
          amount: amount.toFixed(2),
          type,
          status: TransactionStatus.SUCCESS,
          referenceCode: null,
        },
      );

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
}
