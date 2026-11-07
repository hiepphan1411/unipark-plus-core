/** Definitions register at module load, so CRUD and runtime consumers validate the same policy. */
export interface RuntimeParameter<T = unknown> {
  tag: string;
  module: string;
  description: string;
  defaultValue: T;
  dataType: 'number' | 'string';
  isMulti: boolean;
  parse(raw: string): T;
}

export type PolicyDefinitions = Record<string, RuntimeParameter>;
export type PolicyValues<T extends PolicyDefinitions> = {
  [K in keyof T]: T[K] extends RuntimeParameter<infer V> ? V : never;
};
export interface RuntimePolicy<
  T extends PolicyDefinitions = PolicyDefinitions,
> {
  definitions: T;
  validate(values: PolicyValues<T>): void;
}
const registry = new Map<string, RuntimePolicy>();

export function numberParameter(options: {
  tag: string;
  module: string;
  description: string;
  defaultValue: number;
  min: number;
  max?: number;
  integer?: boolean;
}): RuntimeParameter<number> {
  return {
    ...options,
    dataType: 'number',
    isMulti: false,
    parse(raw) {
      const value = raw.trim() === '' ? NaN : Number(raw);
      if (
        !Number.isFinite(value) ||
        value < options.min ||
        value > (options.max ?? Number.MAX_SAFE_INTEGER) ||
        (options.integer !== false && !Number.isSafeInteger(value))
      ) {
        throw new Error(
          `${options.tag}: cần nhập ${options.integer === false ? 'số' : 'số nguyên'} từ ${options.min} đến ${options.max ?? Number.MAX_SAFE_INTEGER}.`,
        );
      }
      return value;
    },
  };
}

/** Store one JSON document in the existing string field; no new client data type is required. */
export function jsonArrayParameter<T>(options: {
  tag: string;
  module: string;
  description: string;
  defaultValue: T[];
  validate(value: unknown): asserts value is T[];
}): RuntimeParameter<T[]> {
  return {
    ...options,
    dataType: 'string',
    isMulti: true,
    parse(raw) {
      let value: unknown;
      try {
        value = JSON.parse(raw);
      } catch {
        throw new Error(
          `${options.tag}: giá trị phải là mảng JSON hợp lệ [...].`,
        );
      }
      options.validate(value);
      return value;
    },
  };
}

export function parameterText(definition: RuntimeParameter): string {
  return typeof definition.defaultValue === 'number'
    ? String(definition.defaultValue)
    : JSON.stringify(definition.defaultValue);
}

export function defineRuntimePolicy<T extends PolicyDefinitions>(
  definitions: T,
  validate: (values: PolicyValues<T>) => void = () => undefined,
): RuntimePolicy<T> {
  const policy = { definitions, validate };
  parseRuntimePolicy(policy, new Map());
  for (const definition of Object.values(definitions)) {
    if (registry.has(definition.tag))
      throw new Error(`Trùng định nghĩa tham số ${definition.tag}`);
    registry.set(definition.tag, policy as RuntimePolicy);
  }
  return policy;
}

export function parseRuntimePolicy<T extends PolicyDefinitions>(
  policy: RuntimePolicy<T>,
  values: ReadonlyMap<string, string>,
): PolicyValues<T> {
  const parsed: Record<string, unknown> = {};
  for (const [key, definition] of Object.entries(policy.definitions)) {
    parsed[key] = definition.parse(
      values.get(definition.tag) ?? parameterText(definition),
    );
  }
  policy.validate(parsed as PolicyValues<T>);
  return parsed as PolicyValues<T>;
}

export function registeredPolicy(tag: string): RuntimePolicy | undefined {
  return registry.get(tag.trim().toUpperCase());
}

export function validateManagedParameter(
  parameter: {
    tag: string;
    value: string;
    defaultValue: string;
    dataType: string;
    isMulti: boolean;
  },
  existingValues: ReadonlyMap<string, string>,
): void {
  const policy = registeredPolicy(parameter.tag);
  if (!policy) return;
  const definition = Object.values(policy.definitions).find(
    (d) => d.tag === parameter.tag,
  )!;
  if (
    parameter.dataType !== definition.dataType ||
    parameter.isMulti !== definition.isMulti
  ) {
    throw new Error(
      `${parameter.tag}: phải giữ kiểu ${definition.dataType} và isMulti=${definition.isMulti} theo định nghĩa nghiệp vụ.`,
    );
  }
  definition.parse(parameter.defaultValue);
  const proposed = new Map(existingValues);
  proposed.set(parameter.tag, parameter.value);
  parseRuntimePolicy(policy, proposed);
}
