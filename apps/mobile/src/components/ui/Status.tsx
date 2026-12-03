import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import type { StatusKey } from '@/api';
import { Icon, type IconName } from '@/components/icons';
import { colors } from '@/theme';

import { Txt } from './Txt';

type Tone = { bg: string; fg: string; icon: IconName };

const GREEN: Tone = { bg: colors.greenTint, fg: colors.greenText, icon: 'check' };
const AMBER: Tone = { bg: colors.amberTint, fg: colors.amberTextStrong, icon: 'clock' };

/** Exact chip map (build spec §6.3). */
export const STATUS_TONES: Record<StatusKey, Tone> = {
  credited: GREEN,
  paid: GREEN,
  approved: GREEN,
  done: GREEN,
  received: GREEN,
  pending: AMBER,
  requested: AMBER,
  collecting: AMBER,
  returning: AMBER,
  review: { bg: colors.errorTint, fg: colors.errorText, icon: 'alert' },
  rejected: { bg: colors.errorTint, fg: colors.errorText, icon: 'close' },
  cancelled: { bg: colors.mute, fg: colors.ink2, icon: 'close' },
};

type Props = {
  status: StatusKey;
  /** Override the label (e.g. "Cancelled · tap to report"). */
  label?: string;
  /**
   * With icon: 5/10 padding pill with a 15 dp icon (detail rows).
   * Without: the 26-tall list chip used in History rows.
   */
  withIcon?: boolean;
};

export function StatusChip({ status, label, withIcon }: Props) {
  const { t } = useTranslation('common');
  const tone = STATUS_TONES[status];
  return (
    <View style={[withIcon ? styles.iconChip : styles.listChip, { backgroundColor: tone.bg }]}>
      {withIcon ? <Icon name={tone.icon} size={15} color={tone.fg} strokeWidth={2.6} /> : null}
      <Txt s={13} w={700} c={tone.fg} numberOfLines={1}>
        {label ?? t(`status.${status}`)}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  iconChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 5,
    paddingLeft: 8,
    paddingRight: 10,
    borderRadius: 999,
    alignSelf: 'flex-end',
  },
  listChip: {
    height: 26,
    paddingHorizontal: 10,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-end',
  },
});
