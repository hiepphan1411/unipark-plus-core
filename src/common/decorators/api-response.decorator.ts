import { applyDecorators, Type } from '@nestjs/common';
import { ApiExtraModels, ApiOkResponse, getSchemaPath } from '@nestjs/swagger';

export const ApiSuccessResponse = <DataDto extends Type<unknown>>(
  dataDto: DataDto,
  description: string = 'Thành công',
) => {
  return applyDecorators(
    ApiExtraModels(dataDto),
    ApiOkResponse({
      description,
      schema: {
        type: 'object',
        properties: {
          statusCode: { type: 'number', example: 200 },
          message: { type: 'string', example: 'Success' },
          data: {
            $ref: getSchemaPath(dataDto),
          },
        },
      },
    }),
  );
};

export const ApiSuccessArrayResponse = <DataDto extends Type<unknown>>(
  dataDto: DataDto,
  description: string = 'Thành công',
) => {
  return applyDecorators(
    ApiExtraModels(dataDto),
    ApiOkResponse({
      description,
      schema: {
        type: 'object',
        properties: {
          statusCode: { type: 'number', example: 200 },
          message: { type: 'string', example: 'Success' },
          data: {
            type: 'array',
            items: { $ref: getSchemaPath(dataDto) },
          },
        },
      },
    }),
  );
};
