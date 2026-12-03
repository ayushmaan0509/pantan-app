import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { ApiError } from '@/api';
import { Icon, type IconName } from '@/components/icons';
import { ErrorCard, Txt } from '@/components/ui';
import { colors, radii } from '@/theme';

/** The server refused because the admin switched this feature off (ADR-0012 §4). */
export const isFeatureOff = (e: unknown): boolean => e instanceof ApiError && e.code === 'FEATURE_OFF';

/** The thing a link pointed at is gone: a hidden group, a removed PDF, product or offer. */
export const isGone = (e: unknown): boolean => e instanceof ApiError && e.code === 'NOT_FOUND';

type Area = 'offers' | 'catalogue';
type GoneWhat = 'group' | 'document' | 'product' | 'offer';

function StateCard({ icon, tone, title, body }: { icon: IconName; tone: 'amber' | 'mute'; title: string; body: string }) {
  const amber = tone === 'amber';
  return (
    <View style={styles.card} accessibilityRole="summary">
      <View style={[styles.icon, { backgroundColor: amber ? colors.amberTint : colors.mute }]}>
        <Icon name={icon} size={28} color={amber ? colors.amberText : colors.ink2} strokeWidth={2.3} />
      </View>
      <Txt s={17} w={800} align="center">
        {title}
      </Txt>
      <Txt s={14} lh={1.45} c={colors.ink2} align="center">
        {body}
      </Txt>
    </View>
  );
}

/** "Paused for now": the offers or catalogue switch is off (ADR-0012 §4). */
export function PausedCard({ area }: { area?: Area }) {
  const { t } = useTranslation('custom');
  return (
    <StateCard
      icon="pause"
      tone="amber"
      title={area ? t(`paused.${area}Title`) : t('paused.title')}
      body={area ? t(`paused.${area}Body`) : t('paused.body')}
    />
  );
}

/** "No longer available": a stale link to something Pantan hid or removed. */
export function GoneCard({ what }: { what?: GoneWhat }) {
  const { t } = useTranslation('custom');
  return <StateCard icon="info" tone="mute" title={t('gone.title')} body={what ? t(`gone.${what}`) : t('gone.body')} />;
}

/**
 * A content query's error: the friendly paused card for FEATURE_OFF, "no longer available" for
 * NOT_FOUND (when `gone` says what it was), and the usual error card with Retry otherwise.
 */
export function ContentError({
  error,
  onRetry,
  area,
  gone,
}: {
  error: unknown;
  onRetry?: () => void;
  area?: Area;
  gone?: GoneWhat;
}) {
  if (isFeatureOff(error)) return <PausedCard area={area} />;
  if (gone && isGone(error)) return <GoneCard what={gone} />;
  return <ErrorCard error={error} onRetry={onRetry} />;
}

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 24,
    paddingHorizontal: 20,
    borderRadius: radii.card,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  icon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
});
