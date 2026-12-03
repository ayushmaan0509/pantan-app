import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Animated, StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';

import { ApiError } from '@/api';
import { Icon, type IconName } from '@/components/icons';
import { colors, radii } from '@/theme';

import { Button } from './Button';
import { Txt } from './Txt';

// ------------------------------------------------------------------ Skeleton

/** Pulsing placeholder block. Compose these to match each screen's layout while loading. */
export function Skeleton({
  width = '100%',
  height,
  radius = 12,
  style,
}: {
  width?: DimensionValue;
  height: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const pulse = useState(() => new Animated.Value(0.5))[0];
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 650, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.5, duration: 650, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <Animated.View
      accessibilityLabel="Loading"
      style={[{ width, height, borderRadius: radius, backgroundColor: '#E9E4DE', opacity: pulse }, style]}
    />
  );
}

/** A generic stack of card skeletons for screens without a bespoke one. */
export function SkeletonList({ count = 4, height = 74 }: { count?: number; height?: number }) {
  return (
    <View style={styles.list}>
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} height={height} radius={18} />
      ))}
    </View>
  );
}

// ------------------------------------------------------------------ ErrorCard

/** Inline error card with Retry (build spec §8). */
export function ErrorCard({ error, onRetry }: { error?: unknown; onRetry?: () => void }) {
  const { t } = useTranslation('common');
  const isNetwork = error instanceof ApiError && error.code === 'NETWORK';
  // ADR-0012 §4: a feature Pantan paused reads as "Paused for now", not as a failure.
  const paused = error instanceof ApiError && error.code === 'FEATURE_OFF';
  return (
    <View style={styles.error} accessibilityRole="alert">
      <Icon name={paused ? 'pause' : 'alert'} size={28} color={paused ? colors.ink2 : colors.errorText} strokeWidth={2.4} />
      <Txt s={16} w={700} align="center">
        {paused ? t('approval:paused.title') : t('errors.loadFailed')}
      </Txt>
      <Txt s={14} lh={1.45} c={colors.ink2} align="center">
        {paused ? t('approval:paused.body') : isNetwork ? t('errors.network') : t('errors.generic')}
      </Txt>
      {onRetry ? <Button label={t('actions.retry')} variant="secondary" onPress={onRetry} style={styles.retry} /> : null}
    </View>
  );
}

/**
 * Loading / error / data switch for a query:
 *   <QueryView q={wallet} skeleton={<WalletSkeleton/>}>{(w) => …}</QueryView>
 */
export function QueryView<T>({
  q,
  skeleton,
  children,
}: {
  q: { data: T | undefined; isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown };
  skeleton?: ReactNode;
  children: (data: T) => ReactNode;
}) {
  if (q.isPending) return <>{skeleton ?? <SkeletonList />}</>;
  if (q.isError || q.data === undefined) return <ErrorCard error={q.error} onRetry={() => void q.refetch()} />;
  return <>{children(q.data)}</>;
}

// ------------------------------------------------------------------ EmptyState

export function EmptyState({ icon = 'search', title, body }: { icon?: IconName; title: string; body?: string }) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Icon name={icon} size={28} color={colors.ink2} />
      </View>
      <Txt s={17} w={800} align="center">
        {title}
      </Txt>
      {body ? (
        <Txt s={14} lh={1.45} c={colors.ink2} align="center">
          {body}
        </Txt>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 10 },
  error: {
    alignItems: 'center',
    gap: 8,
    padding: 20,
    borderRadius: radii.card,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  retry: { alignSelf: 'stretch', marginTop: 6 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 28, paddingHorizontal: 20 },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: colors.mute,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
});
