import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { api, type NotificationItem, type NotificationTone } from '@/api';
import { openLink } from '@/app/navigation/nav';
import { useNow } from '@/components/domain/home';
import { Icon, type IconName } from '@/components/icons';
import { ICONS } from '@/components/icons/glyphs';
import { TopBar } from '@/components/layout/Bars';
import { Screen } from '@/components/layout/Screen';
import { EmptyState, ErrorCard, Skeleton, Txt } from '@/components/ui';
import { useApiMutation, useNotifications } from '@/hooks/api';
import { colors } from '@/theme';
import { isToday, relativeDay, time12 } from '@/utils/format';

/** Icon bubble colours per tone, as the HTML draws them. */
const TONES: Record<NotificationTone, { bg: string; fg: string }> = {
  green: { bg: colors.greenTint, fg: colors.greenText },
  amber: { bg: colors.amberTint, fg: colors.amberTextStrong },
  red: { bg: colors.errorTint, fg: colors.errorText },
  ink: { bg: colors.mute, fg: colors.ink },
  blue: { bg: '#E6EEFC', fg: '#2563D9' },
};
/** "New Offer" items use the brand red tint (tag icon) rather than the error red. */
const OFFER_TONE = { bg: colors.redTint, fg: colors.redDark };

const toneFor = (n: NotificationItem) => (n.tone === 'red' && n.icon === 'tag' ? OFFER_TONE : TONES[n.tone] ?? TONES.ink);
const iconFor = (name: string): IconName => (name in ICONS ? (name as IconName) : 'bell');

/** Notifications (BS §9.6 #62), shared by all roles (DealerNotifications / DistNotifications). */
export function Notifications() {
  const { t } = useTranslation('home');
  const q = useNotifications();
  const markAll = useApiMutation(() => api.markAllNotificationsRead());
  const markOne = useApiMutation((id: string) => api.markNotificationRead(id));
  const clock = useNow(60_000);

  const items = [...(q.data ?? [])].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const unread = items.filter((n) => !n.read).length;
  const today = items.filter((n) => isToday(n.createdAt, clock));
  const earlier = items.filter((n) => !isToday(n.createdAt, clock));

  const open = (n: NotificationItem) => {
    if (!n.read) markOne.mutate(n.id);
    if (n.deepLink) openLink(n.deepLink);
  };

  const timeLabel = (n: NotificationItem) => {
    if (!isToday(n.createdAt, clock)) return relativeDay(n.createdAt, clock);
    const age = clock.getTime() - new Date(n.createdAt).getTime();
    return age < 60_000 ? t('notifications.now') : time12(new Date(n.createdAt));
  };

  const allRead = q.data !== undefined && unread === 0;
  const right = q.data ? (
    <Pressable
      onPress={() => markAll.mutate()}
      disabled={allRead || markAll.isPending}
      accessibilityRole="button"
      style={styles.markBtn}
    >
      <Txt s={14} w={700} c={colors.white}>
        {allRead ? t('notifications.allRead') : t('notifications.markAll')}
      </Txt>
    </Pressable>
  ) : undefined;

  return (
    <Screen header={<TopBar title={t('notifications.title')} right={right} />} contentStyle={styles.content}>
      {q.isPending ? (
        <NotificationsSkeleton />
      ) : q.isError || !q.data ? (
        <ErrorCard error={q.error} onRetry={() => void q.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon="bell" title={t('notifications.emptyTitle')} body={t('notifications.emptyBody')} />
      ) : (
        <>
          {today.length > 0 ? (
            <SectionLabel label={t('notifications.today')} first />
          ) : null}
          {today.map((n) => (
            <Item key={n.id} n={n} time={timeLabel(n)} onPress={() => open(n)} />
          ))}
          {earlier.length > 0 ? (
            <SectionLabel label={t('notifications.earlier')} first={today.length === 0} />
          ) : null}
          {earlier.map((n) => (
            <Item key={n.id} n={n} time={timeLabel(n)} onPress={() => open(n)} />
          ))}
        </>
      )}
    </Screen>
  );
}

function SectionLabel({ label, first }: { label: string; first?: boolean }) {
  return (
    <Txt s={14} w={800} ls={0.06} c={colors.ink2} style={{ marginTop: first ? 4 : 10 }} accessibilityRole="header">
      {label}
    </Txt>
  );
}

function Item({ n, time, onPress }: { n: NotificationItem; time: string; onPress: () => void }) {
  const { t } = useTranslation('home');
  const tone = toneFor(n);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${n.read ? '' : t('notifications.unread') + ', '}${n.title}. ${n.body}. ${time}`}
      style={({ pressed }) => [styles.item, !n.read && styles.itemUnread, pressed && styles.pressed]}
    >
      <View style={[styles.bubble, { backgroundColor: tone.bg }]}>
        <Icon name={iconFor(n.icon)} size={24} color={tone.fg} strokeWidth={2} />
      </View>
      <View style={styles.text}>
        <Txt s={16} w={n.read ? 700 : 800}>
          {n.title}
        </Txt>
        <Txt s={15} lh={1.45} c={colors.ink2}>
          {n.body}
        </Txt>
        <Txt s={13} c={colors.ink2}>
          {time}
        </Txt>
      </View>
      {n.read ? <View style={styles.spacer} /> : <View style={styles.dot} />}
    </Pressable>
  );
}

function NotificationsSkeleton() {
  return (
    <>
      <Skeleton width={70} height={16} radius={6} style={styles.skelLabel} />
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} height={104} radius={18} />
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 14, paddingBottom: 20, gap: 8 },
  markBtn: { height: 44, paddingHorizontal: 10, justifyContent: 'center' },
  pressed: { opacity: 0.88 },
  item: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: 'transparent',
  },
  itemUnread: { backgroundColor: colors.white, borderColor: colors.line },
  bubble: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 3 },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 6, backgroundColor: colors.red },
  spacer: { width: 10 },
  skelLabel: { marginTop: 4 },
});
