import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * Luồng khách vãng lai (không thẻ, không tài khoản): khuôn mặt làm "vé" thay thẻ RFID.
 *  - parking_sessions: ảnh minh chứng khuôn mặt lúc vào/ra, vector SFace 128 chiều lúc vào,
 *    điểm so khớp lúc ra.
 *  - camera_configs.stream_url: MJPEG để web xem trực tiếp camera khuôn mặt.
 * Dùng hasColumn vì dev DB bật synchronize có thể đã sinh sẵn cột.
 */
export class AddWalkInFaceColumns1770000000024 implements MigrationInterface {
  name = 'AddWalkInFaceColumns1770000000024';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const sessionColumns = [
      new TableColumn({
        name: 'entry_face_image',
        type: 'text',
        isNullable: true,
      }),
      new TableColumn({
        name: 'exit_face_image',
        type: 'text',
        isNullable: true,
      }),
      new TableColumn({
        name: 'face_embedding',
        type: 'real',
        isArray: true,
        isNullable: true,
      }),
      new TableColumn({
        name: 'face_match_score',
        type: 'real',
        isNullable: true,
      }),
    ];
    if (await queryRunner.hasTable('parking_sessions')) {
      for (const column of sessionColumns) {
        if (!(await queryRunner.hasColumn('parking_sessions', column.name))) {
          await queryRunner.addColumn('parking_sessions', column);
        }
      }
    }

    if (
      (await queryRunner.hasTable('camera_configs')) &&
      !(await queryRunner.hasColumn('camera_configs', 'stream_url'))
    ) {
      await queryRunner.addColumn(
        'camera_configs',
        new TableColumn({
          name: 'stream_url',
          type: 'varchar',
          isNullable: true,
        }),
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const name of [
      'face_match_score',
      'face_embedding',
      'exit_face_image',
      'entry_face_image',
    ]) {
      if (await queryRunner.hasColumn('parking_sessions', name)) {
        await queryRunner.dropColumn('parking_sessions', name);
      }
    }
    if (await queryRunner.hasColumn('camera_configs', 'stream_url')) {
      await queryRunner.dropColumn('camera_configs', 'stream_url');
    }
  }
}
