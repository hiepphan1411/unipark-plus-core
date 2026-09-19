import { MigrationInterface, QueryRunner, Table, TableIndex } from 'typeorm';

/**
 * Hai bảng của NotificationModule:
 * - notifications: thông báo in-app, người dùng mở lại app vẫn thấy (push có thể bị mất).
 * - user_fcm_tokens: registration token của từng thiết bị, 1 user có thể có nhiều thiết bị.
 *
 * Dùng hasTable + ensureIndex để chạy được cả trên DB mà TypeORM synchronize đã sinh sẵn bảng.
 */
export class CreateNotificationTables1770000000011 implements MigrationInterface {
  name = 'CreateNotificationTables1770000000011';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('notifications'))) {
      await queryRunner.createTable(
        new Table({
          name: 'notifications',
          columns: [
            {
              name: 'id',
              type: 'uuid',
              isPrimary: true,
              isGenerated: true,
              generationStrategy: 'uuid',
            },
            { name: 'user_id', type: 'int' },
            { name: 'title', type: 'varchar', length: '200' },
            { name: 'body', type: 'text' },
            { name: 'type', type: 'varchar' },
            { name: 'data', type: 'jsonb', isNullable: true },
            { name: 'is_read', type: 'boolean', default: false },
            { name: 'created_at', type: 'timestamptz', default: 'now()' },
          ],
          foreignKeys: [
            {
              columnNames: ['user_id'],
              referencedTableName: 'users',
              referencedColumnNames: ['id'],
              onDelete: 'CASCADE',
            },
          ],
        }),
        true,
      );
    }

    await this.ensureIndex(queryRunner, 'notifications', {
      name: 'IDX_notifications_user_id_created_at',
      columnNames: ['user_id', 'created_at'],
    });

    await this.ensureIndex(queryRunner, 'notifications', {
      name: 'IDX_notifications_created_at',
      columnNames: ['created_at'],
    });

    if (!(await queryRunner.hasTable('user_fcm_tokens'))) {
      await queryRunner.createTable(
        new Table({
          name: 'user_fcm_tokens',
          columns: [
            {
              name: 'id',
              type: 'uuid',
              isPrimary: true,
              isGenerated: true,
              generationStrategy: 'uuid',
            },
            { name: 'user_id', type: 'int' },
            { name: 'fcm_token', type: 'varchar', isUnique: true },
            { name: 'device_name', type: 'varchar', isNullable: true },
            { name: 'platform', type: 'varchar' },
            { name: 'last_used_at', type: 'timestamptz' },
            { name: 'created_at', type: 'timestamptz', default: 'now()' },
          ],
          foreignKeys: [
            {
              columnNames: ['user_id'],
              referencedTableName: 'users',
              referencedColumnNames: ['id'],
              onDelete: 'CASCADE',
            },
          ],
        }),
        true,
      );
    }

    await this.ensureIndex(queryRunner, 'user_fcm_tokens', {
      name: 'IDX_user_fcm_tokens_user_id',
      columnNames: ['user_id'],
    });
  }

  /**
   * TypeORM 1.x không có queryRunner.hasIndex - đọc metadata bảng rồi so theo tên index.
   * Cần thiết vì dev đang bật synchronize: index có thể đã được sinh sẵn trước khi chạy migration.
   */
  private async ensureIndex(
    queryRunner: QueryRunner,
    tableName: string,
    options: { name: string; columnNames: string[] },
  ): Promise<void> {
    const table = await queryRunner.getTable(tableName);
    const exists =
      table?.indices.some((index) => index.name === options.name) ?? false;
    if (!exists) {
      await queryRunner.createIndex(tableName, new TableIndex(options));
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('user_fcm_tokens')) {
      await queryRunner.dropTable('user_fcm_tokens');
    }
    if (await queryRunner.hasTable('notifications')) {
      await queryRunner.dropTable('notifications');
    }
  }
}
