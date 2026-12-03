import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BackHeader } from '../../components/BackHeader';
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  InfoIcon,
  PhoneIcon,
} from '../../components/icons';
import { ScreenContainer } from '../../components/ScreenContainer';
import { color, font, radius } from '../../theme/tokens';
import { mockFaqs, SUPPORT_HOURS, SUPPORT_PHONE } from './mockHelp';

// Placeholder route added alongside this screen; typed routes don't include it until regenerated.
const REPORT_PROBLEM: Href = '/report-problem';

export function HelpScreen() {
  const router = useRouter();
  // As in the prototype: first answer open, at most one open at a time.
  const [openId, setOpenId] = useState<string | null>(mockFaqs[0]?.id ?? null);

  return (
    <ScreenContainer edges={['top']}>
      <BackHeader title="Help & Support" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={styles.intro}>How can we help you today?</Text>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Call Support, ${SUPPORT_PHONE}, toll free`}
          // Rejects on devices with no dialer (tablets); nothing more useful to do there.
          onPress={() => Linking.openURL(`tel:${SUPPORT_PHONE}`).catch(() => {})}
          style={({ pressed }) => [styles.callCard, pressed && styles.pressedStrong]}
        >
          <View style={styles.callIcon}>
            <PhoneIcon size={26} color="#FFFFFF" strokeWidth={2} />
          </View>
          <View style={styles.callText}>
            <Text style={styles.callTitle}>Call Support</Text>
            <Text style={styles.callSubtitle}>{SUPPORT_PHONE} · Toll free</Text>
          </View>
          <ChevronRightIcon size={22} color="#FFFFFF" strokeWidth={2.4} />
        </Pressable>

        <View style={styles.hours}>
          <ClockIcon size={18} color={color.ink.secondary} strokeWidth={2} />
          <Text style={styles.hoursText}>Support hours: Mon–Sat, {SUPPORT_HOURS}</Text>
        </View>

        <View style={styles.headingRow}>
          <Text style={styles.heading} accessibilityRole="header">
            Common Questions
          </Text>
        </View>

        <View style={styles.faqCard}>
          {mockFaqs.map((faq) => {
            const open = faq.id === openId;
            return (
              <View key={faq.id} style={styles.faqItem}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: open }}
                  onPress={() => setOpenId(open ? null : faq.id)}
                  style={({ pressed }) => [styles.faqButton, pressed && styles.pressed]}
                >
                  <Text style={styles.question}>{faq.question}</Text>
                  <View style={open && styles.chevronOpen}>
                    <ChevronDownIcon size={22} color={color.ink.secondary} strokeWidth={2} />
                  </View>
                </Pressable>
                {open && <Text style={styles.answer}>{faq.answer}</Text>}
              </View>
            );
          })}
        </View>

        <Pressable
          accessibilityRole="button"
          onPress={() => router.push(REPORT_PROBLEM)}
          style={({ pressed }) => [styles.reportRow, pressed && styles.pressed]}
        >
          <InfoIcon size={24} color={color.ink.primary} strokeWidth={2} />
          <Text style={styles.reportLabel}>Report a problem with a claim</Text>
          <ChevronRightIcon size={20} color={color.ink.secondary} strokeWidth={2} />
        </Pressable>
      </ScrollView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingTop: 8,
    paddingHorizontal: 20,
    paddingBottom: 24,
    gap: 14,
  },
  intro: {
    color: color.ink.secondary,
    fontSize: font.size.bodyLarge,
    fontFamily: font.family.regular,
  },
  callCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: radius.xl,
    backgroundColor: color.brand.primary,
  },
  callIcon: {
    width: 52,
    height: 52,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  callText: {
    flex: 1,
    gap: 2,
  },
  callTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontFamily: font.family.extrabold,
  },
  callSubtitle: {
    color: '#FFFFFF',
    opacity: 0.94,
    fontSize: 15,
    fontFamily: font.family.regular,
  },
  hours: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  hoursText: {
    flex: 1,
    color: color.ink.secondary,
    fontSize: 14,
    fontFamily: font.family.regular,
  },
  headingRow: {
    minHeight: 32,
    justifyContent: 'center',
  },
  heading: {
    color: color.ink.primary,
    fontSize: 18,
    fontFamily: font.family.extrabold,
  },
  faqCard: {
    paddingHorizontal: 16,
    borderRadius: radius.xl,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
  },
  faqItem: {
    borderBottomWidth: 1,
    borderBottomColor: color.surface.border,
  },
  faqButton: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
  },
  question: {
    flex: 1,
    color: color.ink.primary,
    fontSize: 16,
    fontFamily: font.family.bold,
  },
  chevronOpen: {
    transform: [{ rotate: '180deg' }],
  },
  answer: {
    paddingBottom: 16,
    color: color.ink.secondary,
    fontSize: 15,
    lineHeight: 23.25,
    fontFamily: font.family.regular,
  },
  reportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 18,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
  },
  reportLabel: {
    flex: 1,
    color: color.ink.primary,
    fontSize: 16,
    fontFamily: font.family.bold,
  },
  pressed: {
    opacity: 0.7,
  },
  pressedStrong: {
    opacity: 0.85,
  },
});
