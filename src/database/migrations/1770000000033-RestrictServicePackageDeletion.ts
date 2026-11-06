import {
  MigrationInterface,
  QueryRunner,
  TableForeignKey,
  TableIndex,
} from 'typeorm';
import {
  PARKING_SESSION_SERVICE_PACKAGE_FK,
  USER_PACKAGE_SERVICE_PACKAGE_FK,
} from '../../modules/payment/util/service-package-reference.util';

// DDL only. Also works after the manual SQL or development synchronize was applied.
export class RestrictServicePackageDeletion1770000000033 implements MigrationInterface {
  name = 'RestrictServicePackageDeletion1770000000033';

  async up(queryRunner: QueryRunner): Promise<void> {
    for (const [table, constraint] of this.relations) {
      await this.replaceForeignKey(queryRunner, table, constraint, 'RESTRICT');
      const indexName = `IDX_${table}_package_id`;
      const metadata = await queryRunner.getTable(table);
      if (!metadata!.indices.some((index) => index.name === indexName)) {
        await queryRunner.createIndex(
          table,
          new TableIndex({ name: indexName, columnNames: ['package_id'] }),
        );
      }
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const [table, constraint] of this.relations) {
      await this.replaceForeignKey(
        queryRunner,
        table,
        constraint,
        table === 'user_packages' ? 'CASCADE' : 'SET NULL',
      );
      const indexName = `IDX_${table}_package_id`;
      const metadata = await queryRunner.getTable(table);
      if (metadata!.indices.some((index) => index.name === indexName)) {
        await queryRunner.dropIndex(table, indexName);
      }
    }
  }

  private readonly relations = [
    ['user_packages', USER_PACKAGE_SERVICE_PACKAGE_FK],
    ['parking_sessions', PARKING_SESSION_SERVICE_PACKAGE_FK],
  ] as const;

  private async replaceForeignKey(
    queryRunner: QueryRunner,
    tableName: string,
    constraintName: string,
    onDelete: string,
  ): Promise<void> {
    const table = await queryRunner.getTable(tableName);
    if (!table) throw new Error(`Missing required table: ${tableName}`);
    const foreignKeys = table.foreignKeys.filter(
      (key) =>
        key.columnNames.length === 1 &&
        key.columnNames[0] === 'package_id' &&
        key.referencedTableName.split('.').at(-1) === 'service_packages',
    );
    if (
      foreignKeys.length === 1 &&
      foreignKeys[0].name === constraintName &&
      foreignKeys[0].onDelete === onDelete
    ) {
      return;
    }
    for (const key of foreignKeys) await queryRunner.dropForeignKey(table, key);
    await queryRunner.createForeignKey(
      tableName,
      new TableForeignKey({
        name: constraintName,
        columnNames: ['package_id'],
        referencedTableName: 'service_packages',
        referencedColumnNames: ['id'],
        onDelete,
        onUpdate: 'NO ACTION',
      }),
    );
  }
}
