import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Request, Response } from 'express';

interface ErrorResponseBody {
  success: boolean;
  code: number;
  message: string;
  data: unknown;
  pagination: null;
}

// Exception có thể kèm `data` (vd 409 trả chủ thẻ hiện tại) để client xử lý tiếp mà không gọi lại API
function extractData(exception: unknown): unknown {
  if (!(exception instanceof HttpException)) return null;
  const response = exception.getResponse();
  return typeof response === 'object' && response !== null && 'data' in response
    ? response.data
    : null;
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
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const statusCode =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const messageArrayOrString = extractMessage(exception);
    const finalMessage = Array.isArray(messageArrayOrString)
      ? messageArrayOrString[0] // Lấy lỗi đầu tiên nếu là mảng
      : messageArrayOrString;

    const body: ErrorResponseBody = {
      success: false,
      code: statusCode,
      message: finalMessage,
      data: extractData(exception),
      pagination: null,
    };

    response.status(statusCode).json(body);
  }
}
