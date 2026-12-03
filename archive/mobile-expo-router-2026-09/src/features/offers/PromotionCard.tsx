import { useRouter } from 'expo-router';
import type { ComponentType } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  BurstIcon,
  ChevronRightIcon,
  MegaphoneIcon,
  PointsIcon,
  TagIcon,
} from '../../components/icons';
import { color, font, radius } from '../../theme/tokens';
import { ctaHref, formatDayMonth, type Promotion, type PromotionKind } from './types';

type KindStyle = {
  label: string;
  background: string;
  ink: string;
  Icon: ComponentType<{ size?: number; color: string; strokeWidth?: number }>;
};

const KIND_STYLES: Record<PromotionKind, KindStyle> = {
  new_product: {
    label: 'New Product',
    background: color.surface.fillLight,
    ink: color.ink.primary,
    Icon: BurstIcon,
  },
  offer: {
    label: 'Offer',
    background: color.brand.tint,
    ink: color.semantic.danger.textStrong,
    Icon: TagIcon,
  },
  announcement: {
    label: 'Announcement',
    background: color.surface.fillLight,
    ink: color.ink.primary,
    Icon: MegaphoneIcon,
  },
  reward_campaign: {
    label: 'Reward Campaign',
    background: color.semantic.warning.background,
    ink: color.semantic.warning.text,
    Icon: PointsIcon,
  },
};

export function PromotionCard({ promotion }: { promotion: Promotion }) {
  const router = useRouter();
  const kind = KIND_STYLES[promotion.kind];
  const href = ctaHref(promotion.ctaTarget);

  return (
    <View style={styles.card}>
      <View style={styles.metaRow}>
        <View style={[styles.chip, { backgroundColor: kind.background }]}>
          <kind.Icon size={15} color={kind.ink} strokeWidth={2.4} />
          <Text style={[styles.chipText, { color: kind.ink }]}>{kind.label}</Text>
        </View>
        {promotion.startsAt != null && (
          <Text style={styles.date}>{formatDayMonth(promotion.startsAt)}</Text>
        )}
      </View>
      <Text style={styles.title} accessibilityRole="header">
        {promotion.title}
      </Text>
      <Text style={styles.body}>{promotion.body}</Text>
      {href != null && (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`${promotion.ctaLabel ?? 'Know more'}: ${promotion.title}`}
          onPress={() => router.push(href)}
          hitSlop={{ top: 2, bottom: 2 }}
          style={({ pressed }) => [styles.cta, pressed && styles.pressed]}
        >
          <Text style={styles.ctaText}>{promotion.ctaLabel ?? 'Know more'}</Text>
          <ChevronRightIcon size={18} color={color.ink.primary} strokeWidth={2.4} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 8,
    padding: 16,
    borderRadius: radius.xl,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
  },
  chipText: {
    fontSize: 13,
    fontFamily: font.family.extrabold,
  },
  date: {
    color: color.ink.secondary,
    fontSize: 13,
    fontFamily: font.family.regular,
  },
  title: {
    marginTop: 2,
    color: color.ink.primary,
    fontSize: 18,
    lineHeight: 23.4,
    fontFamily: font.family.extrabold,
  },
  body: {
    color: color.ink.secondary,
    fontSize: 15,
    lineHeight: 22.5,
    fontFamily: font.family.regular,
  },
  cta: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 40,
  },
  ctaText: {
    color: color.ink.primary,
    fontSize: 15,
    fontFamily: font.family.extrabold,
  },
  pressed: {
    opacity: 0.7,
  },
});
