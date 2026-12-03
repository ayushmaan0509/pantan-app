import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LayoutAnimation, Linking, Pressable, StyleSheet, View } from 'react-native';

import { go } from '@/app/navigation/nav';
import { Icon } from '@/components/icons';
import { TopBar } from '@/components/layout/Bars';
import { Screen } from '@/components/layout/Screen';
import { ErrorCard, Skeleton, Txt } from '@/components/ui';
import { SUPPORT_HOURS, SUPPORT_PHONE } from '@/config/app';
import { useFaqs } from '@/hooks/api';
import { colors } from '@/theme';

/** Help & Support (build spec §9.6 #66). Lives in the Profile tab stack. */
export function Help() {
  const { t } = useTranslation('profile');
  const faqs = useFaqs();
  // One item open at a time; the first starts open (as the HTML).
  const [open, setOpen] = useState(0);

  const toggle = (i: number) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpen((o) => (o === i ? -1 : i));
  };

  return (
    <Screen inTabs header={<TopBar title={t('help.title')} />} contentStyle={styles.content}>
      <Txt s={17} c={colors.ink2}>
        {t('help.intro')}
      </Txt>

      <Pressable
        onPress={() => void Linking.openURL(`tel:${SUPPORT_PHONE}`)}
        accessibilityRole="button"
        style={({ pressed }) => [styles.call, pressed && styles.pressed]}
      >
        <View style={styles.callIcon}>
          <Icon name="phone" size={26} color={colors.white} />
        </View>
        <View style={styles.flex}>
          <Txt s={18} w={800} c={colors.white}>
            {t('help.call')}
          </Txt>
          <Txt s={15} c={colors.white} style={styles.callSub}>
            {t('help.callSub', { phone: SUPPORT_PHONE })}
          </Txt>
        </View>
        <Icon name="chevronRight" size={22} color={colors.white} strokeWidth={2.4} />
      </Pressable>

      <View style={styles.hours}>
        <Icon name="clock" size={18} color={colors.ink2} />
        <Txt s={14} c={colors.ink2} style={styles.flex}>
          {t('help.hours', { hours: SUPPORT_HOURS })}
        </Txt>
      </View>

      <View style={styles.sectionHead}>
        <Txt s={18} w={800} accessibilityRole="header">
          {t('help.faqs')}
        </Txt>
      </View>

      {faqs.isPending ? (
        <View style={styles.faqCard}>
          {Array.from({ length: 6 }, (_, i) => (
            <View key={i} style={[styles.faqHead, styles.divider]}>
              <Skeleton width="75%" height={16} radius={5} />
            </View>
          ))}
        </View>
      ) : faqs.isError ? (
        <ErrorCard error={faqs.error} onRetry={() => void faqs.refetch()} />
      ) : (
        <View style={styles.faqCard}>
          {faqs.data.map((f, i) => {
            const isOpen = open === i;
            return (
              <View key={f.id} style={styles.divider}>
                <Pressable
                  onPress={() => toggle(i)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isOpen }}
                  style={styles.faqHead}
                >
                  <Txt s={16} w={700} style={styles.flex}>
                    {f.q}
                  </Txt>
                  <View style={isOpen ? styles.flip : undefined}>
                    <Icon name="chevronDown" size={22} color={colors.ink2} />
                  </View>
                </Pressable>
                {isOpen ? (
                  <Txt s={15} lh={1.55} c={colors.ink2} style={styles.answer}>
                    {f.a}
                  </Txt>
                ) : null}
              </View>
            );
          })}
        </View>
      )}

      <Pressable
        onPress={() => go('ReportIssue')}
        accessibilityRole="button"
        style={({ pressed }) => [styles.report, pressed && styles.pressed]}
      >
        <Icon name="info" size={24} color={colors.ink} />
        <Txt s={16} w={700} style={styles.flex}>
          {t('help.report')}
        </Txt>
        <Icon name="chevronRight" size={20} color={colors.ink2} />
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 8, gap: 14 },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.88 },
  call: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: 20,
    backgroundColor: colors.red,
  },
  callIcon: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  callSub: { opacity: 0.94, marginTop: 2 },
  hours: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionHead: { minHeight: 32, justifyContent: 'center' },
  faqCard: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 20,
    paddingHorizontal: 16,
  },
  divider: { borderBottomWidth: 1, borderBottomColor: colors.line },
  faqHead: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  flip: { transform: [{ rotate: '180deg' }] },
  answer: { paddingBottom: 16 },
  report: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 18,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
});
