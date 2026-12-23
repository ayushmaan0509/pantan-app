import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { api, ApiError, type SignupDetailsCheck, type SignupField, type SignupTarget } from '@/api';
import { go } from '@/app/navigation/nav';
import type { SignupDetailsDraft } from '@/app/navigation/routes';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { Button, Field, PasswordField, Txt } from '@/components/ui';
import { SIGNUP_VERIFY_CHANNEL } from '@/config/app';
import { useApiMutation } from '@/hooks/api';
import { toast } from '@/store/ui';
import { colors } from '@/theme';

import { apiCode, PageTitle, type ScreenProps } from '../auth/shared';
import {
  type Errors,
  FieldLabel,
  isEmail,
  isMobile,
  isStrongPassword,
  PasswordStrength,
  isUsername,
  SignupHeader,
} from './parts';

type Key = 'name' | 'mobile' | 'username' | 'email' | 'password' | 'confirm';

/** "9876543210" → "98765 43210", as the HTML shows it. */
const spaced = (d: string) => (d.length > 5 ? `${d.slice(0, 5)} ${d.slice(5)}` : d);

/**
 * SignupDetails, step 2 (build spec §9.2 #6). One screen for every role (the HTML's
 * SignupDetailsDealer / SignupDetailsDistributor differ only in where they link). Validates on
 * submit, checks the username, sends the OTP, then opens OTP with the draft.
 */
/** Sign-up verifies email for now; mobile OTP comes later (ADR-0009 §5–6). */
const EMAIL_REQUIRED = SIGNUP_VERIFY_CHANNEL === 'email';
const targetOf = (d: SignupDetailsDraft): SignupTarget => ({
  channel: SIGNUP_VERIFY_CHANNEL,
  mobile: d.mobile,
  email: d.email,
});

/** Thrown when check_signup_details refuses a field, so no code is sent. */
class FieldsRefused extends Error {
  constructor(readonly check: SignupDetailsCheck) {
    super('Fields refused');
  }
}

export function SignupDetails({ route }: ScreenProps<'SignupDetails'>) {
  const { role, draft, fieldError } = route.params;
  const { t } = useTranslation('signup');
  const [v, setV] = useState(() => ({
    name: draft?.name ?? '',
    mobile: draft?.mobile ?? '',
    username: draft?.username ?? '',
    email: draft?.email ?? '',
    password: draft?.password ?? '',
    confirm: draft?.password ?? '',
  }));
  const [errors, setErrors] = useState<Errors<Key>>({});
  // Sent back from step 4 (ADR-0014 §6): mark the field the server refused. Adjusting state
  // while rendering (not in an effect) when a new fieldError arrives.
  const [shownError, setShownError] = useState<typeof fieldError>(undefined);
  if (fieldError && fieldError !== shownError) {
    setShownError(fieldError);
    setErrors({ [fieldError.field]: fieldError.message });
  }

  /** Our copy for a refused field; the server's message when we have none. */
  const fieldText = (f: SignupField, reason: 'INVALID' | 'TAKEN', message: string) => {
    if (f === 'username') return reason === 'TAKEN' ? t('errors.usernameTaken') : t('errors.usernameInvalid');
    if (f === 'mobile') return reason === 'TAKEN' ? t('errors.mobileTaken') : t('errors.mobileInvalid');
    if (f === 'email') return reason === 'TAKEN' ? t('errors.emailTaken') : t('errors.emailInvalid');
    return message;
  };

  const set = (k: Key, value: string) => {
    setV((s) => ({ ...s, [k]: value }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const send = useApiMutation(
    async (draft: SignupDetailsDraft) => {
      // ADR-0014 §6: check every field the server knows before a code is sent.
      const check = await api.checkSignupDetails({
        role,
        mobile: draft.mobile,
        username: draft.username,
        email: draft.email,
      });
      if (!check.ok) throw new FieldsRefused(check);
      await api.sendSignupOtp(targetOf(draft));
      return draft;
    },
    {
      onSuccess: (draft) => go('OTP', { role, target: targetOf(draft), details: draft }),
      onError: (e) => {
        if (e instanceof FieldsRefused) {
          const next: Errors<Key> = {};
          for (const [f, c] of Object.entries(e.check.fields)) {
            if (c && !c.ok && (f === 'mobile' || f === 'username' || f === 'email')) {
              next[f] = fieldText(f, c.reason, c.message);
            }
          }
          setErrors(next);
          return;
        }
        const code = apiCode(e);
        if (code === 'USERNAME_TAKEN') setErrors({ username: t('errors.usernameTaken') });
        else if (code === 'MOBILE_TAKEN') setErrors({ mobile: t('errors.mobileTaken') });
        else if (code === 'VALIDATION' && e instanceof ApiError && e.meta?.field === 'email') {
          setErrors({ email: e.meta?.reason === 'taken' ? t('errors.emailTaken') : t('errors.emailInvalid') });
        }
        else if (code === 'RATE_LIMITED') toast(t('approval:errors.rateLimited'));
        else if (code === 'FEATURE_OFF') toast(t('approval:paused.signup'));
        else toast(code === 'NETWORK' ? t('common:errors.network') : t('common:errors.generic'));
      },
    },
  );

  const submit = () => {
    const e: Errors<Key> = {};
    if (!v.name.trim()) e.name = t('errors.nameRequired');
    if (!isMobile(v.mobile)) e.mobile = t('errors.mobileInvalid');
    if (!isUsername(v.username)) e.username = t('errors.usernameInvalid');
    if (EMAIL_REQUIRED && !v.email.trim()) e.email = t('errors.emailRequired');
    else if (v.email.trim() && !isEmail(v.email.trim())) e.email = t('errors.emailInvalid');
    if (!isStrongPassword(v.password)) e.password = t('errors.passwordWeak');
    if (v.confirm !== v.password) e.confirm = t('errors.passwordMismatch');
    setErrors(e);
    if (Object.keys(e).length) return;
    send.mutate({
      name: v.name.trim(),
      mobile: v.mobile,
      username: v.username,
      email: v.email.trim() || undefined,
      password: v.password,
    });
  };

  return (
    <Screen
      header={<SignupHeader step={2} />}
      contentStyle={styles.content}
      footer={
        <ActionBar>
          <Button label={t('details.submit')} onPress={submit} loading={send.isPending} />
        </ActionBar>
      }
    >
      <PageTitle title={t('details.title')} subtitle={t('details.subtitle')} />
      <Field
        label={t('details.name')}
        icon="user"
        value={v.name}
        onChangeText={(x) => set('name', x)}
        autoCapitalize="words"
        autoComplete="name"
        textContentType="name"
        error={errors.name}
      />
      <Field
        label={t('details.mobile')}
        prefix={
          <View style={styles.prefix}>
            <Txt s={17} w={700}>
              +91
            </Txt>
          </View>
        }
        value={spaced(v.mobile)}
        onChangeText={(x) => set('mobile', x.replace(/\D/g, '').slice(0, 10))}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
        maxLength={11}
        hint={t('details.mobileHint')}
        error={errors.mobile}
      />
      <Field
        label={t('details.username')}
        icon="idCard"
        value={v.username}
        onChangeText={(x) => set('username', x.toLowerCase().replace(/\s/g, ''))}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username-new"
        textContentType="username"
        maxLength={20}
        hint={t('details.usernameHint')}
        error={errors.username}
      />
      <View style={styles.labelled}>
        <FieldLabel label={t('details.email')} optional={!EMAIL_REQUIRED} />
        <Field
          icon="mail"
          accessibilityLabel={t('details.email')}
          value={v.email}
          onChangeText={(x) => set('email', x)}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
          hint={EMAIL_REQUIRED ? t('details.emailCodeHint') : t('details.emailHint')}
          error={errors.email}
        />
      </View>
      <PasswordField
        label={t('details.password')}
        value={v.password}
        onChangeText={(x) => set('password', x)}
        autoComplete="new-password"
        textContentType="newPassword"
        hint={t('details.passwordHint')}
        error={errors.password}
      />
      <PasswordStrength value={v.password} />
      <PasswordField
        label={t('details.confirm')}
        value={v.confirm}
        onChangeText={(x) => set('confirm', x)}
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="send"
        onSubmitEditing={submit}
        error={errors.confirm}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 8 },
  labelled: { gap: 6 },
  // HTML: 1 px #E8E4DF divider (the shared MobilePrefix uses 1.5 fieldBorder).
  prefix: {
    alignSelf: 'stretch',
    justifyContent: 'center',
    paddingRight: 12,
    marginRight: 2,
    borderRightWidth: 1,
    borderRightColor: colors.line,
  },
});
