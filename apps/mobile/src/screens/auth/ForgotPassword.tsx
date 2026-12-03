import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';

import { api, ApiError } from '@/api';
import { goBack } from '@/app/navigation/nav';
import { TopBar } from '@/components/layout/Bars';
import { Screen } from '@/components/layout/Screen';
import { Button, Field } from '@/components/ui';
import { useApiMutation } from '@/hooks/api';
import { toast } from '@/store/ui';

import { isEmail } from '../signup/parts';
import { PageTitle } from './shared';

/** ForgotPassword (build spec §9.1 #4): email → reset link → toast → back. */
export function ForgotPassword() {
  const { t } = useTranslation('auth');
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);

  const reset = useApiMutation((e: string) => api.requestPasswordReset(e), {
    onSuccess: (_d, e) => {
      toast(t('forgot.sent', { email: e }));
      goBack();
    },
    onError: (e) =>
      toast(e instanceof ApiError && e.code === 'NETWORK' ? t('common:errors.network') : t('common:errors.generic')),
  });

  const submit = () => {
    const e = email.trim();
    if (!isEmail(e)) {
      setError(t('forgot.invalidEmail'));
      return;
    }
    reset.mutate(e);
  };

  return (
    <Screen header={<TopBar title="" />} contentStyle={styles.content}>
      <PageTitle title={t('forgot.title')} subtitle={t('forgot.subtitle')} />
      <Field
        label={t('forgot.email')}
        icon="mail"
        value={email}
        onChangeText={(v) => {
          setEmail(v);
          setError(null);
        }}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
        returnKeyType="send"
        onSubmitEditing={submit}
        error={error}
      />
      <Button label={t('forgot.submit')} onPress={submit} loading={reset.isPending} disabled={!email.trim()} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 8, gap: 18 },
});
