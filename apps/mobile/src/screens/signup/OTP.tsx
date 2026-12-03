import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { api, type Role } from '@/api';
import { goBack, replace } from '@/app/navigation/nav';
import { Icon } from '@/components/icons';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { Button, InfoBox, OtpInput, Txt } from '@/components/ui';
import { useApiMutation } from '@/hooks/api';
import { toast } from '@/store/ui';
import { colors } from '@/theme';
import { formatMobile } from '@/utils/format';

import { apiCode, PageTitle, type ScreenProps } from '../auth/shared';
import { SignupHeader } from './parts';

const STEP4 = {
  ELECTRICIAN: 'SignupElectrician',
  DEALER: 'SignupDealer',
  DISTRIBUTOR: 'SignupDistributor',
} as const satisfies Record<Role, string>;

const RESEND_SEC = 30;

/** "00:24" */
const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

/**
 * OTP, step 3 (build spec §9.2 #7). One screen for every role (OTPDealer / OTPDistributor are
 * aliases). Verifying replaces this screen with the role's step 4, so Back from step 4 returns
 * to SignupDetails rather than to a code that's already been used.
 */
export function OTP({ route }: ScreenProps<'OTP'>) {
  const { role, target, details } = route.params;
  const byEmail = target.channel === 'email';
  const { t } = useTranslation('signup');
  const [code, setCode] = useState('');
  const [wrong, setWrong] = useState(false);
  const [left, setLeft] = useState(RESEND_SEC);

  // UI-only resend countdown: a 1 s tick, not a business time.
  useEffect(() => {
    if (left <= 0) return;
    const id = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [left]);

  const verify = useApiMutation((c: string) => api.verifySignupOtp(target, c), {
    onSuccess: ({ verificationToken }) => replace(STEP4[role], { details, verificationToken }),
    onError: (e) => {
      const c = apiCode(e);
      if (c === 'WRONG_CODE') setWrong(true);
      else toast(c === 'NETWORK' ? t('common:errors.network') : t('common:errors.generic'));
    },
  });

  const resend = useApiMutation(() => api.sendSignupOtp(target), {
    onSuccess: ({ resendInSec }) => {
      setCode('');
      setWrong(false);
      setLeft(resendInSec || RESEND_SEC);
    },
    onError: (e) => toast(apiCode(e) === 'NETWORK' ? t('common:errors.network') : t('common:errors.generic')),
  });

  return (
    <Screen
      header={<SignupHeader step={3} />}
      contentStyle={styles.content}
      footer={
        <ActionBar>
          <Button
            label={t('otp.submit')}
            onPress={() => verify.mutate(code)}
            loading={verify.isPending}
            disabled={code.length !== 6}
          />
        </ActionBar>
      }
    >
      <PageTitle
        title={byEmail ? t('otp.titleEmail') : t('otp.title')}
        subtitle={
          <>
            {t('otp.sentTo')}
            <Txt s={16} w={700} c={colors.ink}>
              {byEmail ? target.email : formatMobile(target.mobile)}
            </Txt>
          </>
        }
      />
      <Pressable onPress={goBack} style={styles.change} accessibilityRole="link">
        <Txt s={15} w={700} c={colors.red}>
          {byEmail ? t('otp.changeEmail') : t('otp.changeNumber')}
        </Txt>
      </Pressable>
      <View style={styles.otp}>
        <OtpInput
          value={code}
          onChange={(c) => {
            setCode(c);
            if (wrong) setWrong(false);
          }}
          error={wrong}
        />
        {wrong ? (
          <Txt s={13} w={600} c={colors.red} accessibilityLiveRegion="polite">
            {t('otp.wrongCode')}
          </Txt>
        ) : null}
      </View>
      {left > 0 ? (
        <View style={styles.resendRow}>
          <Icon name="clock" size={18} color={colors.ink2} strokeWidth={2} />
          <Txt s={15} c={colors.ink2}>
            {t('otp.resendIn')}
            <Txt s={15} w={700} c={colors.ink}>
              {mmss(left)}
            </Txt>
          </Txt>
        </View>
      ) : (
        <Pressable
          onPress={() => resend.mutate()}
          disabled={resend.isPending}
          hitSlop={10}
          style={styles.resendRow}
          accessibilityRole="button"
        >
          <Icon name="clock" size={18} color={colors.red} strokeWidth={2} />
          <Txt s={15} w={700} c={colors.red}>
            {t('otp.resend')}
          </Txt>
        </Pressable>
      )}
      <InfoBox icon="shieldCheck">{byEmail ? t('otp.infoEmail') : t('otp.info')}</InfoBox>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 8, gap: 18 },
  change: { alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center', marginTop: -10 },
  otp: { gap: 8 },
  resendRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 24 },
});
