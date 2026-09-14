import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

export interface StandardResponse<T> {
  statusCode: number;
  message: string;
  data: T;
}

@Injectable()
export class TransformInterceptor<T>
  implements NestInterceptor<T, StandardResponse<T>>
{
  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<StandardResponse<T>> {
    const ctx = context.switchToHttp();
    const response = ctx.getResponse();

    return next.handle().pipe(
      map((data) => {
        // Nếu data đã có dạng chuẩn (ví dụ từ custom controller return), giữ nguyên
        if (data && data.statusCode && data.data !== undefined) {
          return data;
        }

        // Bỏ qua nếu data là luồng file hoặc render
        if (data && typeof data.pipe === 'function') {
          return data;
        }

        return {
          statusCode: response.statusCode,
          message: data?.message || 'Success',
          data: data?.message ? (delete data.message && data) : data,
        };
      }),
    );
  }
}
