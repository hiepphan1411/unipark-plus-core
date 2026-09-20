import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Request, Response } from 'express';

interface ErrorResponseBody {
  statusCode: number;
  message: string;
  timestamp: string;
  path: string;
  errors?: string[];
  [key: string]: unknown;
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

/**
 * Giữ lại các field phụ ngoài statusCode/message (vd errorCode/currentOwner của
 * ConflictException gán thẻ RFID) - đa số exception chỉ truyền message nên hàm này
 * trả object rỗng, không đổi hành vi của các endpoint khác.
 */
function extractExtraFields(exception: unknown): Record<string, unknown> {
  if (!(exception instanceof HttpException)) {
    return {};
  }

  const response = exception.getResponse();
  if (typeof response !== 'object' || response === null) {
    return {};
  }

  const rest = { ...(response as Record<string, unknown>) };
  delete rest.statusCode;
  delete rest.message;
  return rest;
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

    const rawMessage = extractMessage(exception);
    const isArray = Array.isArray(rawMessage);
    const message = isArray ? rawMessage[0] : rawMessage;

    const body: ErrorResponseBody = {
      ...extractExtraFields(exception),
      statusCode,
      message,
      ...(isArray ? { errors: rawMessage } : {}),
      timestamp: new Date().toISOString(),
      path: request.url,
    };

    response.status(statusCode).json(body);
  }
}
