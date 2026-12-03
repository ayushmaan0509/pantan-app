import type { ProductKind } from '@/api/types';

/** The app's product drawings (ProductArt), used for groups and brochures until there are real photos. */
export const KIND_OPTIONS: { value: ProductKind; label: string }[] = [
  { value: 'switch', label: 'Switch' },
  { value: 'socket', label: 'Socket' },
  { value: 'mcb', label: 'MCB' },
  { value: 'wire', label: 'Wire' },
  { value: 'fan', label: 'Fan' },
  { value: 'acc', label: 'Accessory' },
];

export function kindLabel(kind: string): string {
  return KIND_OPTIONS.find((k) => k.value === kind)?.label ?? kind;
}
