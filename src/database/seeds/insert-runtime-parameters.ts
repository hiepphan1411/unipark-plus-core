import { QueryRunner } from 'typeorm';

export interface RuntimeParameterSeed {
  tag: string;
  value: string;
  description: string;
  module: string;
  dataType?: 'number' | 'string' | 'boolean';
  isMulti?: boolean;
}

/** Insert only missing active tags. Never overwrite values or descriptions already edited by users. */
export async function insertRuntimeParameters(
  runner: Pick<QueryRunner, 'query'>,
  seeds: readonly RuntimeParameterSeed[],
): Promise<void> {
  for (const seed of seeds) {
    await runner.query(
      `
      INSERT INTO system_parameters
        (tag,value,description,module,data_type,is_multi,default_value,is_visible,is_config_web,sort_order,is_deleted,created_at)
      SELECT $1::varchar(100),$2::text,$3::text,$4::varchar(50),$5::varchar(30),$6::boolean,$2::text,true,true,
        (SELECT COALESCE(MAX(sort_order),0)+1 FROM system_parameters),false,now()
      WHERE NOT EXISTS (SELECT 1 FROM system_parameters WHERE tag=$1::varchar(100) AND is_deleted=false)
      ON CONFLICT DO NOTHING`,
      [
        seed.tag,
        seed.value,
        seed.description,
        seed.module,
        seed.dataType ?? 'number',
        seed.isMulti ?? false,
      ],
    );
  }
}
