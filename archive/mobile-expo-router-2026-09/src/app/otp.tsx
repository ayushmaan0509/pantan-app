import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ArrowLeftIcon } from '../components/icons';
import { PrimaryButton } from '../components/PrimaryButton';
import { ScreenContainer } from '../components/ScreenContainer';
import { color, font, radius, spacing } from '../theme/tokens';

const OTP_LENGTH = 6;
const RESEND_SECONDS = 30;

/** "+919876543210" -> "+91 98765 43210", matching the prototype's readable grouping. */
function formatDisplayPhone(phone: string | undefined): string | undefined {
  const match = phone?.match(/^\+91(\d{5})(\d{5})$/);
  return match ? `+91 ${match[1]} ${match[2]}` : phone;
}

/**
 * OTP (spec/ui/screens.yaml electrician.OTP, route "/otp"). UX only, per this iteration's
 * scope — no Firebase Auth verification yet; any 6 digits "verify" successfully so the flow
 * can be reviewed end to end. Real verifyOtp() wiring is follow-up work, not this pass.
 *
 * Fix applied vs. the prototype (see ui/screens.yaml knownIssues on this screen): the
 * back-header has a real, visible title ("Verify OTP") — the prototype shipped this blank.
 */
export default function Otp() {
  const { phone } = useLocalSearchParams<{ phone?: string }>();
  const displayPhone = formatDisplayPhone(phone) ?? '+91 98765 43210';

  const [digits, setDigits] = useState<string[]>(Array(OTP_LENGTH).fill(''));
  const [secondsLeft, setSecondsLeft] = useState(RESEND_SECONDS);
  const inputRefs = useRef<(TextInput | null)[]>([]);

  const code = digits.join('');
  const isComplete = code.length === OTP_LENGTH;

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setInterval(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearInterval(timer);
  }, [secondsLeft]);

  function handleChangeDigit(index: number, value: string) {
    const digit = value.replace(/[^0-9]/g, '').slice(-1);
    setDigits((prev) => {
      const next = [...prev];
      next[index] = digit;
      return next;
    });
    if (digit && index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handleKeyPress(index: number, key: string) {
    if (key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  }

  function handleVerify() {
    if (!isComplete) return;
    // No real verification yet — see file header. Replace, not push: OTP shouldn't be
    // reachable via back-navigation once "verified".
    router.replace('/home');
  }

  function handleResend() {
    setSecondsLeft(RESEND_SECONDS);
    setDigits(Array(OTP_LENGTH).fill(''));
    inputRefs.current[0]?.focus();
  }

  const resendLabel = useMemo(() => {
    const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
    const ss = String(secondsLeft % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }, [secondsLeft]);

  return (
    <ScreenContainer style={styles.container}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={styles.backButton}
        >
          <ArrowLeftIcon size={26} color={color.ink.primary} />
        </Pressable>
        <Text style={styles.headerTitle}>Verify OTP</Text>
        <View style={styles.backButton} />
      </View>

      <View style={styles.body}>
        <View style={styles.titleBlock}>
          <Text style={styles.title}>Enter OTP</Text>
          <Text style={styles.subtitle}>
            Sent to <Text style={styles.subtitleStrong}>{displayPhone}</Text>
            {'  ·  '}
            <Text style={styles.changeLink} onPress={() => router.back()}>
              Change
            </Text>
          </Text>
        </View>

        <View style={styles.otpRow}>
          {digits.map((digit, index) => (
            <TextInput
              key={index}
              ref={(el) => {
                inputRefs.current[index] = el;
              }}
              value={digit}
              onChangeText={(value) => handleChangeDigit(index, value)}
              onKeyPress={({ nativeEvent }) => handleKeyPress(index, nativeEvent.key)}
              keyboardType="number-pad"
              maxLength={1}
              style={[styles.otpBox, digit ? styles.otpBoxFilled : undefined]}
              accessibilityLabel={`OTP digit ${index + 1}`}
            />
          ))}
        </View>

        {secondsLeft > 0 ? (
          <Text style={styles.resendHint}>
            Resend OTP in <Text style={styles.resendCountdown}>{resendLabel}</Text>
          </Text>
        ) : (
          <Text style={styles.resendLink} onPress={handleResend}>
            Resend OTP
          </Text>
        )}

        <PrimaryButton label="Verify & Continue" onPress={handleVerify} disabled={!isComplete} />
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
    justifyContent: 'space-between',
    height: 56,
  },
  backButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: font.size.h3,
    fontFamily: font.family.extrabold,
    color: color.ink.primary,
  },
  body: {
    flex: 1,
    paddingTop: spacing.xl,
    gap: spacing.lg,
  },
  titleBlock: {
    gap: spacing.sm,
  },
  title: {
    fontSize: font.size.display,
    fontFamily: font.family.extrabold,
    color: color.ink.primary,
  },
  subtitle: {
    fontSize: font.size.bodyLarge,
    fontFamily: font.family.regular,
    color: color.ink.secondary,
    lineHeight: 24,
  },
  subtitleStrong: {
    color: color.ink.primary,
    fontFamily: font.family.bold,
  },
  changeLink: {
    color: color.brand.primary,
    fontFamily: font.family.bold,
  },
  otpRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
  },
  otpBox: {
    width: 48,
    height: 60,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: color.surface.fillMedium,
    backgroundColor: color.surface.card,
    textAlign: 'center',
    fontSize: 26,
    fontFamily: font.family.extrabold,
    color: color.ink.primary,
  },
  otpBoxFilled: {
    borderColor: color.ink.primary,
  },
  resendHint: {
    fontSize: font.size.body,
    fontFamily: font.family.regular,
    color: color.ink.secondary,
  },
  resendCountdown: {
    color: color.ink.primary,
    fontFamily: font.family.bold,
  },
  resendLink: {
    fontSize: font.size.body,
    color: color.brand.primary,
    fontFamily: font.family.bold,
  },
});
