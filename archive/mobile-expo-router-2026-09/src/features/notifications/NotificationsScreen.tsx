import { useFocusEffect, useRouter } from 'expo-router';
import { Fragment, useCallback, useState, type ComponentType } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BackHeader } from '../../components/BackHeader';
import { CheckIcon, ClockIcon, CloseIcon, GiftIcon, TagIcon } from '../../components/icons';
import { ScreenContainer } from '../../components/ScreenContainer';
import { markNotificationsRead } from '../../mocks/mockStore';
import { color, font } from '../../theme/tokens';
import { mockNotifications, type MockNotification, type NotificationKind } from './mockNotifications';

type KindStyle = {
  background: string;
  ink: string;
  Icon: ComponentType<{ size?: number; color: string; strokeWidth?: number }>;
};

const KIND_STYLES: Record<NotificationKind, KindStyle> = {
  claim_approved: {
    background: color.semantic.success.background,
    ink: color.semantic.success.text,
    Icon: CheckIcon,
  },
  redemption_requested: {
    background: color.semantic.warning.background,
    ink: color.semantic.warning.textStrong,
    Icon: GiftIcon,
  },
  promotion: {
    background: color.brand.tint,
    ink: color.semantic.danger.textStrong,
    Icon: TagIcon,
  },
  claim_rejected: {
    background: color.semantic.danger.background,
    ink: color.semantic.danger.text,
    Icon: CloseIcon,
  },
  claim_submitted: {
    background: color.surface.fillLight,
    ink: color.ink.primary,
    Icon: ClockIcon,
  },
};

const SECTIONS: { key: MockNotification['section']; label: string }[] = [
  { key: 'today', label: 'TODAY' },
  { key: 'earlier', label: 'EARLIER' },
];

export function NotificationsScreen() {
  const router = useRouter();
  const [unreadIds, setUnreadIds] = useState(
    () => new Set(mockNotifications.filter((n) => n.unread).map((n) => n.id)),
  );

  // Opening the inbox clears Home's bell badge; per-item dots stay until tapped or "Mark all read".
  useFocusEffect(
    useCallback(() => {
      markNotificationsRead();
    }, []),
  );

  const markAllRead = () => {
    setUnreadIds(new Set());
    markNotificationsRead();
  };

  const open = (item: MockNotification) => {
    setUnreadIds((prev) => {
      if (!prev.has(item.id)) return prev;
      const next = new Set(prev);
      next.delete(item.id);
      return next;
    });
    switch (item.kind) {
      case 'claim_approved':
        if (item.claimId) {
          router.push({ pathname: '/claim/[id]/approved', params: { id: item.claimId } });
        }
        break;
      case 'promotion':
        router.push('/offers', { withAnchor: true });
        break;
      default:
        // No claim-detail screen yet; History is where the claim/redemption is listed.
        router.push('/rewards/history', { withAnchor: true });
    }
  };

  return (
    <ScreenContainer>
      <BackHeader
        title="Notifications"
        right={
          <Pressable
            accessibilityRole="button"
            onPress={markAllRead}
            style={({ pressed }) => [styles.markAll, pressed && styles.pressed]}
          >
            <Text style={styles.markAllText}>Mark all read</Text>
          </Pressable>
        }
      />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {SECTIONS.map(({ key, label }, sectionIndex) => {
          const items = mockNotifications.filter((n) => n.section === key);
          if (items.length === 0) return null;
          return (
            <Fragment key={key}>
              <Text
                style={[styles.sectionHeading, sectionIndex > 0 && styles.sectionHeadingLater]}
                accessibilityRole="header"
              >
                {label}
              </Text>
              {items.map((item) => (
                <NotificationRow
                  key={item.id}
                  item={item}
                  unread={unreadIds.has(item.id)}
                  onPress={() => open(item)}
                />
              ))}
            </Fragment>
          );
        })}
      </ScrollView>
    </ScreenContainer>
  );
}

function NotificationRow({
  item,
  unread,
  onPress,
}: {
  item: MockNotification;
  unread: boolean;
  onPress: () => void;
}) {
  const kind = KIND_STYLES[item.kind];

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${unread ? 'Unread. ' : ''}${item.title}. ${item.body} ${item.timeLabel}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, unread && styles.rowUnread, pressed && styles.pressed]}
    >
      <View style={[styles.iconCircle, { backgroundColor: kind.background }]}>
        <kind.Icon size={24} color={kind.ink} strokeWidth={2} />
      </View>
      <View style={styles.text}>
        <Text style={[styles.title, unread && styles.titleUnread]}>{item.title}</Text>
        <Text style={styles.body}>{item.body}</Text>
        <Text style={styles.time}>{item.timeLabel}</Text>
      </View>
      <View style={[styles.dotSlot, unread && styles.unreadDot]} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  markAll: {
    height: 44,
    paddingHorizontal: 10,
    justifyContent: 'center',
  },
  markAllText: {
    color: color.brand.primary,
    fontSize: 14,
    fontFamily: font.family.bold,
  },
  content: {
    paddingHorizontal: 20,
    paddingBottom: 20,
    gap: 8,
  },
  sectionHeading: {
    marginTop: 4,
    color: color.ink.secondary,
    fontSize: 14,
    letterSpacing: 0.84,
    fontFamily: font.family.extrabold,
  },
  sectionHeadingLater: {
    marginTop: 10,
  },
  row: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: 'transparent',
  },
  rowUnread: {
    backgroundColor: color.surface.card,
    borderColor: color.surface.border,
  },
  pressed: {
    opacity: 0.7,
  },
  iconCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    flex: 1,
    gap: 3,
  },
  title: {
    color: color.ink.primary,
    fontSize: 16,
    fontFamily: font.family.bold,
  },
  titleUnread: {
    fontFamily: font.family.extrabold,
  },
  body: {
    color: color.ink.secondary,
    fontSize: 15,
    lineHeight: 21.75,
    fontFamily: font.family.regular,
  },
  time: {
    color: color.ink.secondary,
    fontSize: 13,
    fontFamily: font.family.regular,
  },
  dotSlot: {
    width: 10,
  },
  unreadDot: {
    height: 10,
    borderRadius: 5,
    marginTop: 6,
    backgroundColor: color.brand.primary,
  },
});
