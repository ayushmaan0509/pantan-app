import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { PrimaryButton } from '../components/PrimaryButton';
import { ScreenContainer } from '../components/ScreenContainer';
import { color, font, radius, spacing } from '../theme/tokens';

// Matches user.schema.json's phoneNumber pattern (^\+91[6-9][0-9]{9}$), checked on the local
// 10-digit part only — the +91 prefix is fixed UI, not typed by the user.
const INDIAN_MOBILE_LOCAL_PART = /^[6-9]\d{9}$/;

/**
 * Login (spec/ui/screens.yaml electrician.Login, route "/login"). UX only, per this iteration's
 * scope — no Firebase Auth call yet; "Get OTP" just navigates forward with the number so the
 * OTP screen has something to display.
 *
 * Fixes applied vs. the prototype (see ui/screens.yaml knownIssues on this screen):
 * - No dead "Terms & Conditions" link to a Help screen that doesn't have Terms content yet —
 *   rendered as plain text until that content and its real destination exist.
 * - "Ask your dealer to register you" stays informational only, on purpose — Dealer-initiated
 *   registration (RegisterElectrician) is a Dealer-side screen, out of scope for this pass.
 */
export default function Login() {
  const [localNumber, setLocalNumber] = useState('');

  const isValid = useMemo(
    () => INDIAN_MOBILE_LOCAL_PART.test(localNumber),
    [localNumber],
  );

  function handleGetOtp() {
    if (!isValid) return;
    router.push({ pathname: '/otp', params: { phone: `+91${localNumber}` } });
  }

  return (
    <ScreenContainer style={styles.container}>
      <View style={styles.header}>
        <View style={styles.logoChip}>
          <Text style={styles.logoChipText}>P</Text>
        </View>
        <Text style={styles.brand}>Pantan Rewards</Text>
      </View>

      <View style={styles.body}>
        <View style={styles.titleBlock}>
          <Text style={styles.title}>Login with your mobile number</Text>
          <Text style={styles.subtitle}>We will send a 6-digit OTP to this number.</Text>
        </View>

        <View style={styles.fieldBlock}>
          <Text style={styles.fieldLabel}>Mobile Number</Text>
          <View style={styles.fieldRow}>
            <View style={styles.fieldPrefix}>
              <Text style={styles.fieldPrefixText}>+91</Text>
            </View>
            <TextInput
              value={localNumber}
              onChangeText={(text) => setLocalNumber(text.replace(/[^0-9]/g, '').slice(0, 10))}
              keyboardType="number-pad"
              returnKeyType="done"
              onSubmitEditing={handleGetOtp}
              maxLength={10}
              placeholder="98765 43210"
              placeholderTextColor={color.surface.fillMuted}
              style={styles.fieldInput}
              accessibilityLabel="Mobile number"
            />
          </View>
        </View>

        <PrimaryButton label="Get OTP" onPress={handleGetOtp} disabled={!isValid} />

        <Text style={styles.legal}>
          By continuing, you agree to our Terms &amp; Conditions.
        </Text>

        <View style={styles.spacer} />

        <View style={styles.infoCard}>
          <Text style={styles.infoTitle}>New to Pantan Rewards?</Text>
          <Text style={styles.infoBody}>Ask your dealer to register you.</Text>
        </View>
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: spacing.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingTop: spacing.md,
  },
  logoChip: {
    width: 40,
    height: 40,
    borderRadius: radius.sm + 1,
    backgroundColor: color.brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoChipText: {
    color: '#FFFFFF',
    fontFamily: font.family.extrabold,
    fontSize: font.size.small,
  },
  brand: {
    fontSize: font.size.h3,
    fontFamily: font.family.extrabold,
    color: color.ink.primary,
  },
  body: {
    flex: 1,
    paddingTop: spacing.xxl,
    gap: spacing.lg,
  },
  titleBlock: {
    gap: spacing.sm,
  },
  title: {
    fontSize: font.size.display,
    fontFamily: font.family.extrabold,
    color: color.ink.primary,
    lineHeight: 36,
  },
  subtitle: {
    fontSize: font.size.bodyLarge,
    fontFamily: font.family.regular,
    color: color.ink.secondary,
    lineHeight: 24,
  },
  fieldBlock: {
    gap: spacing.sm,
  },
  fieldLabel: {
    fontSize: font.size.body,
    fontFamily: font.family.bold,
    color: color.ink.primary,
  },
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 60,
    borderRadius: radius.lg,
    borderWidth: 2,
    borderColor: color.ink.primary,
    backgroundColor: color.surface.card,
    overflow: 'hidden',
  },
  fieldPrefix: {
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRightWidth: 1,
    borderRightColor: color.surface.border,
    backgroundColor: color.surface.fillLight,
  },
  fieldPrefixText: {
    fontSize: font.size.h3,
    fontFamily: font.family.bold,
    color: color.ink.primary,
  },
  fieldInput: {
    flex: 1,
    height: '100%',
    paddingHorizontal: spacing.lg,
    fontSize: font.size.h3,
    fontFamily: font.family.bold,
    letterSpacing: 1,
    color: color.ink.primary,
  },
  legal: {
    fontSize: font.size.small,
    fontFamily: font.family.regular,
    color: color.ink.secondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  spacer: {
    flex: 1,
  },
  infoCard: {
    borderWidth: 1,
    borderColor: color.surface.border,
    borderRadius: radius.xl,
    backgroundColor: color.surface.card,
    padding: spacing.lg,
    gap: 2,
    marginBottom: spacing.lg,
  },
  infoTitle: {
    fontSize: font.size.bodyLarge,
    fontFamily: font.family.bold,
    color: color.ink.primary,
  },
  infoBody: {
    fontSize: font.size.body,
    fontFamily: font.family.regular,
    color: color.ink.secondary,
  },
});
