import { color } from '../../theme/tokens';
import type { EntryDisplay, StatusTone } from './ledger';

export const toneColors: Record<StatusTone, { background: string; text: string }> = {
  success: { background: color.semantic.success.background, text: color.semantic.success.text },
  danger: { background: color.semantic.danger.background, text: color.semantic.danger.text },
  warning: { background: color.semantic.warning.background, text: color.semantic.warning.textStrong },
};

const VOID_POINTS = '#8A847D';

export const pointsToneStyle: Record<EntryDisplay['pointsTone'], { color: string; textDecorationLine?: 'line-through' }> = {
  earned: { color: color.semantic.success.textStrong },
  void: { color: VOID_POINTS, textDecorationLine: 'line-through' },
  spent: { color: color.ink.primary },
};
