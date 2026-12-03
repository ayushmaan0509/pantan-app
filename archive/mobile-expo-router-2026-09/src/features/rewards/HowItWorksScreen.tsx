import { useRouter } from 'expo-router';
import type { ComponentType } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BackHeader } from '../../components/BackHeader';
import {
  ChevronRightIcon,
  GiftIcon,
  HelpCircleIcon,
  PointsIcon,
  ScanIcon,
  ShieldCheckIcon,
  StoreIcon,
} from '../../components/icons';
import { ScreenContainer } from '../../components/ScreenContainer';
import { useMockStore } from '../../mocks/mockStore';
import { color, font } from '../../theme/tokens';
import { formatNumber } from '../claim/mockClaimDisplay';

/**
 * "Know more" behind the Rewards how-it-works strip (screens.yaml HowItWorksDetail). Copy may
 * only state rules settled in spec/rules/reward-rules.yaml — see that entry's contentRules
 * before adding anything (no earning rate, expiry or redemption maximum yet).
 */

type Icon = ComponentType<{ size?: number; color: string; strokeWidth?: number }>;

type Step = {
  Icon: Icon;
  title: string;
  body: string;
  points?: string[];
};

// Rule 7's three named reasons, electrician-facing wording (matches Help FAQ).
const REJECTION_REASONS = [
  'The QR code was already used',
  'The product is not eligible',
  'It was not bought from your dealer',
];

export function HowItWorksScreen() {
  const router = useRouter();
  const { thresholdPoints, rewardValueInr } = useMockStore((s) => s.redeem);
  const minPoints = formatNumber(thresholdPoints);
  const rewardInr = formatNumber(rewardValueInr);

  const steps: Step[] = [
    {
      Icon: ScanIcon,
      title: 'Scan the product QR',
      body: 'Every eligible Pantan product has its own QR code. Scan it in the app, or enter the code by hand if it won’t scan. Each code can be used only once.',
    },
    {
      Icon: StoreIcon,
      title: 'Your dealer approves',
      body: 'Your claim goes to your dealer to check. You’ll get a notification when it’s approved or rejected. A claim can be rejected if:',
      points: REJECTION_REASONS,
    },
    {
      Icon: PointsIcon,
      title: 'Points are added',
      body: 'Points are added to your balance only after approval — never before. The points for each product are shown when you scan it.',
    },
    {
      Icon: GiftIcon,
      title: 'Redeem for cash',
      body: `Once you have ${minPoints} points, tap Redeem. Your dealer pays you ₹${rewardInr} in cash, straight away.`,
    },
  ];

  const facts = [
    { value: '1 pt = ₹1', label: 'Point value' },
    { value: `${minPoints} pts`, label: 'Minimum to redeem' },
    { value: 'Cash', label: 'Paid by your dealer' },
  ];

  return (
    <ScreenContainer edges={['top']}>
      <BackHeader title="How it works" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={styles.intro}>
          Earn points on the Pantan products you buy, and turn them into cash at your dealer.
        </Text>

        <View style={styles.facts}>
          {facts.map((f) => (
            <View key={f.label} style={styles.fact} accessible accessibilityLabel={`${f.label}: ${f.value}`}>
              <Text style={styles.factValue}>{f.value}</Text>
              <Text style={styles.factLabel}>{f.label}</Text>
            </View>
          ))}
        </View>

        <View style={styles.card} accessibilityRole="list">
          {steps.map((step, i) => {
            const last = i === steps.length - 1;
            return (
              <View key={step.title} style={styles.step} accessible accessibilityLabel={stepLabel(i, step)}>
                <View style={styles.rail}>
                  <View style={[styles.iconCircle, last && styles.iconCircleHighlight]}>
                    <step.Icon size={22} color={last ? color.brand.primary : color.ink.primary} />
                  </View>
                  {!last && <View style={styles.line} />}
                </View>
                <View style={[styles.stepBody, !last && styles.stepBodySpaced]}>
                  <Text style={styles.stepNumber}>Step {i + 1}</Text>
                  <Text style={styles.stepTitle}>{step.title}</Text>
                  <Text style={styles.stepText}>{step.body}</Text>
                  {step.points && (
                    <View style={styles.points}>
                      {step.points.map((p) => (
                        <View key={p} style={styles.pointRow}>
                          <View style={styles.bullet} />
                          <Text style={styles.pointText}>{p}</Text>
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              </View>
            );
          })}
        </View>

        <View style={styles.note}>
          <ShieldCheckIcon size={22} color={color.semantic.success.textStrong} />
          <View style={styles.noteBody}>
            <Text style={styles.noteTitle}>Who pays for your rewards?</Text>
            <Text style={styles.noteText}>
              Pantan does. Your dealer pays you first, and is then paid back by Pantan
              through its distributors.
            </Text>
          </View>
        </View>

        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Still have questions? Open Help and FAQs"
          onPress={() => router.push('/help')}
          style={({ pressed }) => [styles.helpRow, pressed && styles.pressed]}
        >
          <HelpCircleIcon size={22} color={color.ink.secondary} />
          <View style={styles.noteBody}>
            <Text style={styles.helpTitle}>Still have questions?</Text>
            <Text style={styles.helpText}>See Help & FAQs</Text>
          </View>
          <ChevronRightIcon size={20} color={color.ink.secondary} />
        </Pressable>
      </ScrollView>
    </ScreenContainer>
  );
}

function stepLabel(i: number, step: Step) {
  const extra = step.points ? ` ${step.points.join('. ')}.` : '';
  return `Step ${i + 1}: ${step.title}. ${step.body}${extra}`;
}

const styles = StyleSheet.create({
  content: {
    paddingTop: 4,
    paddingHorizontal: 20,
    paddingBottom: 28,
    gap: 16,
  },
  intro: {
    color: color.ink.secondary,
    fontSize: font.size.body,
    lineHeight: 22,
    fontFamily: font.family.regular,
  },
  facts: {
    flexDirection: 'row',
    gap: 10,
  },
  fact: {
    flex: 1,
    paddingVertical: 14,
    paddingHorizontal: 10,
    borderRadius: 16,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
    alignItems: 'center',
    gap: 4,
  },
  factValue: {
    color: color.ink.primary,
    fontSize: 17,
    fontFamily: font.family.extrabold,
  },
  factLabel: {
    color: color.ink.secondary,
    fontSize: 12,
    lineHeight: 15,
    fontFamily: font.family.medium,
    textAlign: 'center',
  },
  card: {
    padding: 18,
    borderRadius: 20,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
  },
  step: {
    flexDirection: 'row',
    gap: 14,
  },
  rail: {
    alignItems: 'center',
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: color.surface.fillLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircleHighlight: {
    backgroundColor: color.brand.tint,
  },
  line: {
    flex: 1,
    width: 2,
    marginVertical: 6,
    borderRadius: 1,
    backgroundColor: color.surface.border,
  },
  stepBody: {
    flex: 1,
    paddingTop: 2,
  },
  stepBodySpaced: {
    paddingBottom: 22,
  },
  stepNumber: {
    color: color.brand.primary,
    fontSize: 12,
    letterSpacing: 0.6,
    fontFamily: font.family.bold,
    textTransform: 'uppercase',
  },
  stepTitle: {
    marginTop: 2,
    color: color.ink.primary,
    fontSize: 17,
    fontFamily: font.family.extrabold,
  },
  stepText: {
    marginTop: 6,
    color: color.ink.secondary,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: font.family.regular,
  },
  points: {
    marginTop: 8,
    gap: 6,
  },
  pointRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  bullet: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: color.ink.secondary,
  },
  pointText: {
    flex: 1,
    color: color.ink.primary,
    fontSize: 14,
    lineHeight: 19,
    fontFamily: font.family.medium,
  },
  note: {
    flexDirection: 'row',
    gap: 12,
    padding: 16,
    borderRadius: 16,
    backgroundColor: color.semantic.success.background,
  },
  noteBody: {
    flex: 1,
    gap: 3,
  },
  noteTitle: {
    color: color.semantic.success.text,
    fontSize: 15,
    fontFamily: font.family.bold,
  },
  noteText: {
    color: color.semantic.success.text,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: font.family.regular,
  },
  helpRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    minHeight: 64,
    borderRadius: 16,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
  },
  helpTitle: {
    color: color.ink.primary,
    fontSize: 15,
    fontFamily: font.family.bold,
  },
  helpText: {
    color: color.ink.secondary,
    fontSize: 13,
    fontFamily: font.family.medium,
  },
  pressed: {
    opacity: 0.7,
  },
});
