import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Pressable, StyleSheet, View } from 'react-native';

import type { PictureBanner } from '@/api';
import { openLink } from '@/app/navigation/nav';
import { Icon } from '@/components/icons';
import { Txt } from '@/components/ui';
import { useSession } from '@/store/session';
import { colors } from '@/theme';

import { pictureBannerTarget } from './bannerLinks';

/** The admin panel's recommended picture size, 1080 × 600 (ADR-0012 §1). */
export const PICTURE_ASPECT = 1080 / 600;

/**
 * A picture banner (ADR-0012 §1): the uploaded picture fills a card with the designed banner's
 * radius and shadow room. It keeps the picture's 1080 × 600 shape, or fills the slide's height
 * when a taller designed banner shares the carousel. The image loader caches the picture; a
 * picture that fails to load shows its label instead, until the picture changes or the banners
 * are read again (`loadedAt`, e.g. pull-to-refresh), when it tries again.
 */
export function PictureBannerCard({
  banner,
  width,
  loadedAt = 0,
}: {
  banner: PictureBanner;
  width: number;
  /** When the banners were last read (the query's dataUpdatedAt). */
  loadedAt?: number;
}) {
  const { t } = useTranslation('custom');
  const role = useSession((s) => s.session?.role);
  const target = pictureBannerTarget(banner.link, role);
  // Which load failed: this picture, as of this read of the banners. Anything newer retries.
  const attempt = `${loadedAt}|${banner.imageUrl}`;
  const [failedAttempt, setFailedAttempt] = useState<string | null>(null);
  const failed = failedAttempt === attempt;

  const open = () => {
    if (target) openLink(target);
  };

  const body = (
    <View style={styles.card}>
      {failed ? (
        <View style={styles.fallback}>
          <Icon name="alert" size={22} color={colors.ink2} />
          <Txt s={15} w={800} align="center" numberOfLines={2}>
            {banner.label}
          </Txt>
          <Txt s={12.5} c={colors.ink2} align="center">
            {t('banner.imageFailed')}
          </Txt>
        </View>
      ) : (
        <Image
          source={{ uri: banner.imageUrl }}
          resizeMode="cover"
          style={StyleSheet.absoluteFill}
          onError={() => setFailedAttempt(attempt)}
          accessibilityIgnoresInvertColors
        />
      )}
    </View>
  );

  const size = { minHeight: Math.round(width / PICTURE_ASPECT) };
  return target ? (
    <Pressable
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={t('banner.openLabel', { label: banner.label })}
      style={({ pressed }) => [styles.shadow, size, pressed && styles.pressed]}
    >
      {body}
    </Pressable>
  ) : (
    <View style={[styles.shadow, size]} accessible accessibilityRole="image" accessibilityLabel={banner.label}>
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  shadow: {
    flexGrow: 1,
    borderRadius: 24,
    backgroundColor: colors.mute,
    boxShadow: '0 10px 22px rgba(28,27,26,0.14)',
  },
  card: { flex: 1, borderRadius: 24, overflow: 'hidden' },
  fallback: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, padding: 20 },
  pressed: { opacity: 0.92 },
});
