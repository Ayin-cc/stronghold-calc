import type { CalcInput, OptionDef } from '../../types.ts';

type Options = CalcInput['operatorOptions'];
type Toggle = Extract<OptionDef, { kind: 'toggle' }>;
type Int = Extract<OptionDef, { kind: 'int' }>;
type Select = Extract<OptionDef, { kind: 'select' }>;

export function optionValue(options: Options, def: Toggle): boolean;
export function optionValue(options: Options, def: Int): number;
export function optionValue(options: Options, def: Select): string;
export function optionValue(options: Options, def: Toggle | Int | Select): boolean | number | string {
  const value = options?.[def.id];
  switch (def.kind) {
    case 'toggle': return typeof value === 'boolean' ? value : def.default;
    case 'int': return typeof value === 'number' && Number.isInteger(value)
      ? Math.min(def.max, Math.max(def.min, value)) : def.default;
    case 'select': return typeof value === 'string' && def.choices.some(choice => choice.value === value) ? value : def.default;
  }
}
