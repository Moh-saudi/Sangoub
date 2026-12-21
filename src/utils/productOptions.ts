import type { ProductOptionGroup } from '../types/index.ts';

export const MULTI_OPTION_SEPARATOR = ' + ';

/**
 * Separators accepted when reading several choices of one group: " + " (this
 * module, the mobile app) and "، " (flattenSelectedOptions in productVariants).
 */
const MULTI_OPTION_SPLIT = / \+ |،\s*/;

/**
 * Same rule as productVariants.isMultiSelectGroup, plus the legacy `multiple`
 * flag of older products.
 */
export function isMultiSelectGroup(group: ProductOptionGroup): boolean {
  if (group.selectionType === 'multiple' || group.type === 'checkbox') return true;
  if (group.selectionType === 'single' || group.type === 'radio') return false;
  return group.isAddonGroup === true || group.multiple === true;
}

export function parseSelectedOptionValues(
  group: ProductOptionGroup,
  raw: unknown,
): string[] {
  if (raw == null || raw === '') return [];
  if (Array.isArray(raw)) {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const entry of raw) {
      if (typeof entry !== 'string') continue;
      const trimmed = entry.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      out.push(trimmed);
    }
    return out;
  }
  if (typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (group.options.some((opt) => opt.name === trimmed)) {
    return [trimmed];
  }
  if (isMultiSelectGroup(group)) {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const part of trimmed.split(MULTI_OPTION_SPLIT)) {
      const name = part.trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      out.push(name);
    }
    return out;
  }
  return [trimmed];
}

export function formatSelectedOptionValues(names: string[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of names) {
    const trimmed = String(name || '').trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out.join(MULTI_OPTION_SEPARATOR);
}

export function isOptionSelected(
  group: ProductOptionGroup,
  currentValue: string | undefined,
  optionName: string,
): boolean {
  return parseSelectedOptionValues(group, currentValue).includes(optionName);
}

export function toggleOptionSelection(
  group: ProductOptionGroup,
  currentValue: string | undefined,
  optionName: string | null,
): string | undefined {
  if (optionName === null) return undefined;
  if (isMultiSelectGroup(group)) {
    const current = new Set(parseSelectedOptionValues(group, currentValue));
    if (current.has(optionName)) current.delete(optionName);
    else current.add(optionName);
    const ordered = group.options
      .map((opt) => opt.name)
      .filter((name) => current.has(name));
    const extras = [...current].filter(
      (name) => !group.options.some((opt) => opt.name === name),
    );
    const next = [...ordered, ...extras];
    return next.length > 0 ? formatSelectedOptionValues(next) : undefined;
  }
  if (!group.required && currentValue === optionName) {
    return undefined;
  }
  return optionName;
}

export function calculateOptionsExtraPrice(
  optionGroups: ProductOptionGroup[] | undefined,
  selectedOptions: Record<string, string | string[]> | undefined,
): number {
  if (!optionGroups || !selectedOptions) return 0;
  let extra = 0;
  for (const group of optionGroups) {
    const chosen = parseSelectedOptionValues(group, selectedOptions[group.title]);
    for (const name of chosen) {
      const option = group.options.find((opt) => opt.name === name);
      if (option) {
        const add = Number(option.price || option.priceModifier || 0);
        if (Number.isFinite(add) && add > 0) extra += add;
      }
    }
  }
  return extra;
}

export function initialSelectedOptions(
  optionGroups: ProductOptionGroup[] | undefined,
): Record<string, string> {
  const initial: Record<string, string> = {};
  if (!optionGroups) return initial;
  for (const group of optionGroups) {
    if (group.required && !isMultiSelectGroup(group) && group.options.length > 0) {
      initial[group.title] = group.options[0].name;
    }
  }
  return initial;
}
