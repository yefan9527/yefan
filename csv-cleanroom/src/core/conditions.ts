import { parseNumber } from './numeric';
import type { Combine, Condition, ConditionOp } from './types';

export const CONDITION_OPS: { op: ConditionOp; label: string; needsValue: boolean }[] = [
  { op: 'contains', label: 'contains', needsValue: true },
  { op: 'notContains', label: 'does not contain', needsValue: true },
  { op: 'equals', label: 'equals', needsValue: true },
  { op: 'notEquals', label: 'does not equal', needsValue: true },
  { op: 'startsWith', label: 'starts with', needsValue: true },
  { op: 'endsWith', label: 'ends with', needsValue: true },
  { op: 'empty', label: 'is empty', needsValue: false },
  { op: 'notEmpty', label: 'is not empty', needsValue: false },
  { op: 'regex', label: 'matches regex', needsValue: true },
  { op: 'gt', label: '> (number)', needsValue: true },
  { op: 'gte', label: '≥ (number)', needsValue: true },
  { op: 'lt', label: '< (number)', needsValue: true },
  { op: 'lte', label: '≤ (number)', needsValue: true },
];

export class ConditionError extends Error {}

export function opNeedsValue(op: ConditionOp): boolean {
  return CONDITION_OPS.find((o) => o.op === op)?.needsValue ?? true;
}

export type RowPredicate = (row: string[]) => boolean;

/**
 * Compile one condition into a predicate.
 * Text operators ignore leading/trailing whitespace and are case-insensitive
 * unless `caseSensitive` is set. Numeric operators are false for non-numeric cells.
 */
export function compileCondition(c: Condition, columnCount: number): RowPredicate {
  if (!Number.isInteger(c.column) || c.column < 0 || c.column >= columnCount) {
    throw new ConditionError(`Column #${c.column + 1} does not exist`);
  }
  const col = c.column;
  const cs = !!c.caseSensitive;
  const norm = (s: string) => (cs ? s.trim() : s.trim().toLowerCase());
  const value = c.value ?? '';
  const v = norm(value);
  switch (c.op) {
    case 'contains':
      return (r) => norm(r[col]).includes(v);
    case 'notContains':
      return (r) => !norm(r[col]).includes(v);
    case 'equals':
      return (r) => norm(r[col]) === v;
    case 'notEquals':
      return (r) => norm(r[col]) !== v;
    case 'startsWith':
      return (r) => norm(r[col]).startsWith(v);
    case 'endsWith':
      return (r) => norm(r[col]).endsWith(v);
    case 'empty':
      return (r) => r[col].trim() === '';
    case 'notEmpty':
      return (r) => r[col].trim() !== '';
    case 'regex': {
      let re: RegExp;
      try {
        re = new RegExp(value, cs ? '' : 'i');
      } catch (e) {
        throw new ConditionError(`Invalid regular expression /${value}/: ${(e as Error).message}`);
      }
      return (r) => re.test(r[col]);
    }
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const n = parseNumber(value);
      if (Number.isNaN(n)) throw new ConditionError(`"${value}" is not a number`);
      const op = c.op;
      return (r) => {
        const x = parseNumber(r[col]);
        if (Number.isNaN(x)) return false;
        return op === 'gt' ? x > n : op === 'gte' ? x >= n : op === 'lt' ? x < n : x <= n;
      };
    }
    default:
      throw new ConditionError(`Unknown operator ${(c as Condition).op}`);
  }
}

export function compileConditions(conditions: Condition[], combine: Combine, columnCount: number): RowPredicate {
  if (conditions.length === 0) throw new ConditionError('Add at least one condition');
  const preds = conditions.map((c) => compileCondition(c, columnCount));
  if (preds.length === 1) return preds[0];
  return combine === 'and' ? (r) => preds.every((p) => p(r)) : (r) => preds.some((p) => p(r));
}

export function describeCondition(c: Condition): string {
  const label = CONDITION_OPS.find((o) => o.op === c.op)?.label ?? c.op;
  const name = c.columnName ?? `#${c.column + 1}`;
  if (!opNeedsValue(c.op)) return `${name} ${label}`;
  const shown = c.op === 'regex' ? `/${c.value}/` : `"${c.value}"`;
  return `${name} ${label} ${shown}${c.caseSensitive ? ' (case-sensitive)' : ''}`;
}
