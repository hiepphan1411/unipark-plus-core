import {
  StreamableFile,
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

export interface PaginationMeta {
  currentPage: number;
  pageSize: number;
  totalPages: number;
  totalItems: number;
}

export interface StandardResponse<T> {
  success: boolean;
  code: number;
  message: string;
  data: T;
  pagination: PaginationMeta | null;
}

@Injectable()
export class TransformInterceptor<T> implements NestInterceptor<
  T,
  StandardResponse<T>
> {
  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<StandardResponse<T>> {
    const ctx = context.switchToHttp();
    const response = ctx.getResponse();

    return next.handle().pipe(
      map((data) => {
        // Nếu data đã có dạng chuẩn (chứa success và code), giữ nguyên
        if (data && data.success !== undefined && data.code !== undefined) {
          return data;
        }

        // Bỏ qua nếu data là luồng file hoặc render (ảnh camera trả StreamableFile)
        if (
          data instanceof StreamableFile ||
          (data && typeof data.pipe === 'function')
        ) {
          return data;
        }

        let items = data;
        let pagination: PaginationMeta | null = null;
        const message = data?.message || 'Thành công';

        // Xử lý phân trang nếu có items, total, page, limit
        if (
          data &&
          typeof data === 'object' &&
          Array.isArray(data.items) &&
          typeof data.total === 'number' &&
          typeof data.page === 'number' &&
          typeof data.limit === 'number'
        ) {
          const {
            items: paginatedItems,
            total,
            page,
            limit,
            message: _m,
            ...rest
          } = data;

          pagination = {
            currentPage: page,
            pageSize: limit,
            totalPages: Math.ceil(total / limit),
            totalItems: total,
          };

          // Gộp các thuộc tính bổ sung (nếu có, ví dụ unreadCount) vào data chung với items
          items =
            Object.keys(rest).length > 0
              ? { items: paginatedItems, ...rest }
              : paginatedItems;
        } else if (data && data.message) {
          // Loại bỏ message khỏi data object gốc nếu không phải phân trang
          delete data.message;
          items = data;
        }

        return {
          success: true,
          code: response.statusCode,
          message: message,
          data: items,
          pagination,
        };
      }),
    );
  }
}
