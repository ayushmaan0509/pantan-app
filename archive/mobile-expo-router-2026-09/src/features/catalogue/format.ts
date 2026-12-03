/** Non-breaking space between a value and its unit, so "16 A" never wraps with "A" alone. */
export function keepUnitsTogether(name: string): string {
  return name.replace(/(\d) (A|mA|mm|W)\b/g, '$1 $2');
}
