import type { Category } from '../../../plugin-sdk';

export function resolveItemTransactionCategoryId(
  categories: Category[],
  txType: 'expense' | 'income',
  preferredIds: readonly string[]
): string {
  const sameType = categories.filter((c) => c.type === txType);
  if (sameType.length === 0) {
    return preferredIds[0] ?? (txType === 'income' ? 'cat_other_in' : 'cat_other');
  }

  for (const activeOnly of [true, false]) {
    for (const id of preferredIds) {
      const hit = sameType.find((c) => c.id === id && (!activeOnly || !c.isArchived));
      if (hit) return hit.id;
    }
  }

  const defaultOtherId = txType === 'income' ? 'cat_other_in' : 'cat_other';
  const defaultOther = sameType.find((c) => c.id === defaultOtherId);
  if (defaultOther) return defaultOther.id;

  const namedOther =
    sameType.find((c) => !c.isArchived && c.name.trim() === '其他') ??
    sameType.find((c) => c.name.trim() === '其他');
  if (namedOther) return namedOther.id;

  return (sameType.find((c) => !c.isArchived) ?? sameType[0]).id;
}
