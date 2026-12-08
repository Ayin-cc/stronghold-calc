import { expect, it } from 'vitest';
import { calculate, operatorOptionsSchema, scenarioOptionsSchema } from './index.ts';
import { baselineInputs, baselineMetrics } from './fixtures/scenario-baseline.ts';
import snapshot from './fixtures/scenario-baseline.json' with { type: 'json' };

function compare(actual: unknown, expected: unknown, path: string): void {
  if (typeof expected === 'number') {
    expect(typeof actual, path).toBe('number');
    expect(Math.abs((actual as number) - expected), path).toBeLessThanOrEqual(1e-9 * Math.abs(expected));
  } else if (Array.isArray(expected)) {
    expect(actual, path).toHaveLength(expected.length);
    for (const [index, value] of expected.entries()) compare((actual as unknown[])[index], value, path + '/' + index);
  } else if (expected && typeof expected === 'object') {
    expect(Object.keys(actual as object).sort(), path).toEqual(Object.keys(expected).sort());
    for (const [key, value] of Object.entries(expected)) compare((actual as Record<string, unknown>)[key], value, path + '/' + key);
  } else expect(actual, path).toBe(expected);
}

it('缺省与显式填写的默认开关均复现改动前的全量输出', () => {
  const expected = new Map(snapshot as [string, ReturnType<typeof baselineMetrics>][]);
  expect(expected.size).toBe(snapshot.length);
  for (const [key, input] of baselineInputs()) {
    expect(expected.has(key), key).toBe(true);
    compare(baselineMetrics(calculate(input)), expected.get(key), key);
    const scenario = Object.fromEntries(scenarioOptionsSchema(input).map(option => [option.id, option.default]));
    const operatorOptions = Object.fromEntries(operatorOptionsSchema(input.charId, input.skillId)
      .flatMap(option => option.kind === 'times' ? [] : [[option.id, option.default]]));
    compare(baselineMetrics(calculate({ ...input, scenario, operatorOptions })), expected.get(key), key + '/explicit');
    expected.delete(key);
  }
  expect(expected.size).toBe(0);
}, 60000);
