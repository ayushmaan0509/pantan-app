import { StackActions, useNavigation } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import type { TFunction } from 'i18next';

import { ApiError, type Role } from '@/api';
import { go, goBack, navigationRef } from '@/app/navigation/nav';
import type { DetailsField, SignupDetailsDraft } from '@/app/navigation/routes';
import { Icon } from '@/components/icons';
import { Checkbox, Field, SelectField, Txt } from '@/components/ui';
import { toast } from '@/store/ui';
import { colors } from '@/theme';

import { apiCode } from '../auth/shared';

/* Pieces shared by the four sign-up steps (build spec §9.2). */

export const STATES = ['West Bengal', 'Jharkhand', 'Bihar', 'Odisha', 'Other'] as const;

// ------------------------------------------------------------------ validation (build spec §10.4)

export const isMobile = (s: string) => /^[6-9]\d{9}$/.test(s);
export const isUsername = (s: string) => /^[a-z0-9._]{3,20}$/.test(s);
export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
/**
 * The server's rule (supabase/config.toml: minimum_password_length 8, letters_digits): at least
 * 8 characters with at least one letter and one number. Checked here so a password the server
 * would refuse never gets past the details step.
 */
export const isStrongPassword = (s: string) => s.length >= 8 && /\d/.test(s) && /[A-Za-z]/.test(s);

/** 0 = doesn't meet the rule yet, 1 = OK (meets it), 2 = strong (12+, or 10+ with mixed case or a symbol). */
export function passwordStrength(s: string): 0 | 1 | 2 {
  if (!isStrongPassword(s)) return 0;
  const variety = (/[a-z]/.test(s) && /[A-Z]/.test(s) ? 1 : 0) + (/[^A-Za-z0-9]/.test(s) ? 1 : 0);
  return s.length >= 12 || (s.length >= 10 && variety > 0) || variety === 2 ? 2 : 1;
}

/** The live meter under Create Password: three bars, a word, and the rule's three checks. */
export function PasswordStrength({ value }: { value: string }) {
  const { t } = useTranslation('signup');
  if (!value) return null;
  const level = passwordStrength(value);
  const tone = level === 2 ? colors.green : level === 1 ? colors.amberStar : colors.red;
  const word = t(level === 2 ? 'strength.strong' : level === 1 ? 'strength.ok' : 'strength.weak');
  const checks: [boolean, string][] = [
    [value.length >= 8, t('strength.length')],
    [/[A-Za-z]/.test(value), t('strength.letter')],
    [/\d/.test(value), t('strength.number')],
  ];
  return (
    <View style={pw.wrap} accessibilityLiveRegion="polite" accessibilityLabel={t('strength.label', { word })}>
      <View style={pw.bars}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={[pw.bar, { backgroundColor: i <= level ? tone : colors.line }]} />
        ))}
        <Txt s={13} w={800} c={tone} style={pw.word}>
          {word}
        </Txt>
      </View>
      <View style={pw.checks}>
        {checks.map(([ok, text]) => (
          <View key={text} style={pw.check}>
            <Icon name={ok ? 'check' : 'close'} size={14} color={ok ? colors.green : colors.ink2} strokeWidth={2.6} />
            <Txt s={12.5} w={600} c={ok ? colors.green : colors.ink2}>
              {text}
            </Txt>
          </View>
        ))}
      </View>
    </View>
  );
}

const pw = StyleSheet.create({
  wrap: { gap: 6, marginTop: -6, marginBottom: 4 },
  bars: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  bar: { flex: 1, height: 5, borderRadius: 3 },
  word: { minWidth: 56, textAlign: 'right' },
  checks: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});
export const isPincode = (s: string) => /^\d{6}$/.test(s);
/** The real GSTIN layout, the same check as app.arg_gstin on the server (e.g. 19ABCDE1234F1Z5). */
export const isGstin = (s: string) => /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(s);

/** Upper-case letters and digits only, max 15 (GSTIN input). */
export const cleanGstin = (s: string) => s.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 15);

/**
 * Toast for a failed register* call (signup namespace `t`). Field errors were caught on step 2.
 * Any other refusal from the server shows the server's own message ("Enter a valid 15-character
 * GSTIN."), never a bare "Something went wrong", so the user can fix it.
 */
export function registerErrorToast(
  e: unknown,
  t: TFunction,
  back?: { role: Role; details: SignupDetailsDraft },
): string | undefined {
  const code = apiCode(e);
  const field = e instanceof ApiError && typeof e.meta?.field === 'string' ? e.meta.field : undefined;
  // ADR-0014 §6: a refusal about a field on the details step (taken meanwhile, or invalid) goes
  // back there with that field marked, keeping what he typed.
  const detailsError: { field: DetailsField; message: string } | null =
    code === 'USERNAME_TAKEN'
      ? { field: 'username', message: t('errors.usernameTaken') }
      : code === 'MOBILE_TAKEN'
        ? { field: 'mobile', message: t('errors.mobileTaken') }
        : code === 'VALIDATION' && field && DETAILS_FIELDS.includes(field as DetailsField)
          ? {
              field: field as DetailsField,
              message:
                field === 'email' && e instanceof ApiError && e.meta?.reason === 'taken'
                  ? t('errors.emailTaken')
                  : (e as ApiError).message || t('common:errors.generic'),
            }
          : null;
  if (detailsError) {
    toast(detailsError.message);
    if (back && navigationRef.isReady()) {
      navigationRef.dispatch(
        StackActions.popTo('SignupDetails', { role: back.role, draft: back.details, fieldError: detailsError }),
      );
    }
    return undefined;
  }
  if (code === 'VALIDATION' && field) {
    // A field on this step: the caller marks it; the toast says what's wrong.
    toast((e as ApiError).message || t('common:errors.generic'));
    return field;
  }
  if (code === 'NETWORK') toast(t('common:errors.network'));
  // ADR-0012 §4: Pantan paused this sign-up meanwhile; ADR-0009 §12 usage limits.
  else if (code === 'FEATURE_OFF') toast(t('approval:paused.signup'));
  else if (code === 'RATE_LIMITED') toast(t('approval:errors.rateLimited'));
  else if (code && e instanceof Error && e.message) toast(e.message);
  else toast(t('common:errors.generic'));
  return undefined;
}

const DETAILS_FIELDS: DetailsField[] = ['name', 'mobile', 'username', 'email', 'password'];

/** Drop errors as the user edits a field. */
export type Errors<K extends string> = Partial<Record<K, string>>;

// ------------------------------------------------------------------ header

/**
 * Red `signup_head`: back, "Create account", "Step n of 4", then a 4-segment progress bar
 * (white for done steps, 30% white for the rest).
 */
export function SignupHeader({ step, onBack }: { step: 1 | 2 | 3 | 4; onBack?: () => void }) {
  const { t } = useTranslation('signup');
  const { t: tc } = useTranslation('common');
  return (
    <View style={styles.header}>
      <View style={styles.headerRow}>
        <Pressable
          onPress={onBack ?? goBack}
          style={styles.back}
          accessibilityRole="button"
          accessibilityLabel={tc('actions.back')}
        >
          <Icon name="arrowLeft" size={26} color={colors.white} />
        </Pressable>
        <Txt s={17} w={800} c={colors.white} style={styles.flex} accessibilityRole="header">
          {t('header.title')}
        </Txt>
        <Txt s={14} w={700} c={colors.white} style={styles.step}>
          {t('header.step', { n: step })}
        </Txt>
      </View>
      <View
        style={styles.progress}
        accessibilityRole="progressbar"
        accessibilityLabel={t('header.progress')}
        accessibilityValue={{ min: 1, max: 4, now: step }}
      >
        {[1, 2, 3, 4].map((i) => (
          <View key={i} style={[styles.segment, i <= step ? styles.segmentOn : null]} />
        ))}
      </View>
    </View>
  );
}

// ------------------------------------------------------------------ fields

/** "Email (optional)": label 15/700 with the 500/ink2 "(optional)". */
export function FieldLabel({ label, optional }: { label: string; optional?: boolean }) {
  const { t } = useTranslation('signup');
  return (
    <Txt s={15} w={700}>
      {label}
      {optional ? (
        <Txt s={15} w={500} c={colors.ink2}>
          {' '}
          {t('fields.optional')}
        </Txt>
      ) : null}
    </Txt>
  );
}

type Location = { pincode: string; city: string; state: string };

/** Pincode | City (two columns, gap 12), then the State select. Used by all three step-4 screens. */
export function LocationFields({
  value,
  onChange,
  errors,
}: {
  value: Location;
  onChange: (patch: Partial<Location>) => void;
  errors: Errors<'pincode' | 'city'>;
}) {
  const { t } = useTranslation('signup');
  return (
    <>
      <View style={styles.twoCol}>
        <Field
          label={t('fields.pincode')}
          value={value.pincode}
          onChangeText={(v) => onChange({ pincode: v.replace(/\D/g, '').slice(0, 6) })}
          keyboardType="number-pad"
          maxLength={6}
          error={errors.pincode}
          style={styles.flex}
        />
        <Field
          label={t('fields.city')}
          value={value.city}
          onChangeText={(v) => onChange({ city: v })}
          autoCapitalize="words"
          error={errors.city}
          style={styles.flex}
        />
      </View>
      <SelectField
        label={t('fields.state')}
        value={value.state}
        options={STATES}
        onChange={(v) => onChange({ state: v })}
        display={(v) => t(`states.${v}`)}
      />
    </>
  );
}

/**
 * "I agree to the Pantan Rewards Terms & Conditions". The Terms route only exists in the
 * logged-in stack, so the link opens Terms only where that route is registered; in the
 * logged-out stack it is styled text (reported to the coordinator).
 */
export function TermsCheckbox({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  const { t } = useTranslation('signup');
  const navigation = useNavigation();
  const canOpenTerms = navigation.getState()?.routeNames.includes('Terms') ?? false;
  return (
    <Checkbox checked={checked} onChange={onChange}>
      {t('fields.termsBefore')}
      <Txt
        s={15}
        w={700}
        c={colors.red}
        onPress={canOpenTerms ? () => go('Terms') : undefined}
        accessibilityRole={canOpenTerms ? 'link' : undefined}
      >
        {t('fields.termsLink')}
      </Txt>
    </Checkbox>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    backgroundColor: colors.red,
    paddingLeft: 12,
    paddingRight: 20,
    paddingBottom: 14,
    gap: 6,
  },
  headerRow: { height: 60, flexDirection: 'row', alignItems: 'center', gap: 6 },
  back: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  step: { opacity: 0.92 },
  progress: { marginLeft: 8, flexDirection: 'row', gap: 6 },
  segment: { flex: 1, height: 6, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.3)' },
  segmentOn: { backgroundColor: colors.white },
  twoCol: { flexDirection: 'row', gap: 12 },
});
