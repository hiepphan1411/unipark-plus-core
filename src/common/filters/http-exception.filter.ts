import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Response } from 'express';

// Cùng envelope với TransformInterceptor để client chỉ đọc một dạng response
interface ErrorResponseBody {
  success: boolean;
  code: number;
  message: string;
  data: unknown;
  pagination: null;
  /** Đủ danh sách lỗi khi class-validator trả mảng - `message` chỉ giữ lỗi đầu tiên */
  errors?: string[];
}

// Field mặc định Nest tự gắn vào response của HttpException, không phải dữ liệu nghiệp vụ
const RESERVED_KEYS = new Set(['statusCode', 'message', 'error', 'data']);

/**
 * Dữ liệu kèm theo lỗi để client xử lý tiếp mà không gọi lại API (vd 409 trả chủ thẻ hiện tại).
 * Chấp nhận cả hai cách ném exception đang có trong code:
 *  - `{ message, data: {...} }`             -> trả nguyên `data`
 *  - `{ message, errorCode, currentOwner }` -> gom field phụ vào `data`
 * Exception chỉ có message thì `data` là null như trước.
 */
function extractData(exception: unknown): unknown {
  if (!(exception instanceof HttpException)) return null;

  const response = exception.getResponse();
  if (typeof response !== 'object' || response === null) return null;

  const body = response as Record<string, unknown>;
  if ('data' in body) return body.data ?? null;

  const extra = Object.fromEntries(
    Object.entries(body).filter(([key]) => !RESERVED_KEYS.has(key)),
  );
  return Object.keys(extra).length > 0 ? extra : null;
}

function extractMessage(exception: unknown): string | string[] {
  if (!(exception instanceof HttpException)) {
    return 'Internal server error';
  }

  const response = exception.getResponse();
  if (typeof response === 'string') {
    return response;
  }

  const { message } = response as { message?: string | string[] };
  return message ?? exception.message;
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();

    const statusCode =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const rawMessage = extractMessage(exception);
    const isArray = Array.isArray(rawMessage);

    const body: ErrorResponseBody = {
      success: false,
      code: statusCode,
      message: isArray ? rawMessage[0] : rawMessage,
      data: extractData(exception),
      pagination: null,
      ...(isArray ? { errors: rawMessage } : {}),
    };

    response.status(statusCode).json(body);
  }
}
