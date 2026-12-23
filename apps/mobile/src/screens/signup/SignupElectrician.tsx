import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { api, ApiError, type Lang, type RegisterElectrician } from '@/api';
import { replace } from '@/app/navigation/nav';
import { DealerPickerField, useDealerPicker, useDealerRequestErrorText } from '@/components/domain/approval';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { Button, ConfirmSheet, SelectField, Txt } from '@/components/ui';
import { refreshAppConfig, useApiMutation, useFeature } from '@/hooks/api';
import { usePrefs } from '@/store/prefs';
import { toast } from '@/store/ui';
import { colors } from '@/theme';

import { PageTitle, type ScreenProps } from '../auth/shared';
import {
  type Errors,
  isPincode,
  LocationFields,
  registerErrorToast,
  SignupHeader,
  STATES,
  TermsCheckbox,
} from './parts';

/** App Language options in the order the brief lists them (HTML shows English, हिन्दी). */
const LANGS: Lang[] = ['en', 'hi', 'bn'];

/** register_electrician refusals that are about the chosen dealer (CONTRACT-0012-0013). */
const DEALER_ERRORS = ['NOT_FOUND', 'NOT_ACTIVE', 'LIMIT_REACHED'];

/**
 * SignupElectrician, step 4 (build spec §9.2 #8, ADR-0013 §2). Where he works, then "Your
 * dealer": a typed or scanned dealer ID, looked up so he sees the shop name. Create Account asks
 * him to confirm the dealer, then registers (the dealer gets a request and he becomes a guest
 * until approved), applies the chosen app language, and replaces this step with SignupDone.
 * With the electrician_dealer_approval flag off there is no dealer step and he is active at once.
 */
export function SignupElectrician({ route }: ScreenProps<'SignupElectrician'>) {
  const { details, verificationToken } = route.params;
  const { t } = useTranslation('signup');
  const ta = useTranslation('approval').t;
  const needsDealer = useFeature('electrician_dealer_approval');
  const dealer = useDealerPicker();
  const dealerErrorText = useDealerRequestErrorText();
  const [loc, setLoc] = useState({ pincode: '', city: '', state: STATES[0] as string });
  const [language, setLanguage] = useState<Lang>(usePrefs.getState().language);
  const [terms, setTerms] = useState(false);
  const [errors, setErrors] = useState<Errors<'pincode' | 'city'>>({});
  const [confirming, setConfirming] = useState(false);

  const register = useApiMutation((p: RegisterElectrician) => api.registerElectrician(p), {
    onSuccess: (session, p) => {
      setConfirming(false);
      usePrefs.getState().setLanguage(p.language);
      replace('SignupDone', { session, username: p.username, dealerName: dealer.found?.name });
    },
    onError: (e) => {
      setConfirming(false);
      if (e instanceof ApiError && (DEALER_ERRORS.includes(e.code) || (e.code === 'VALIDATION' && e.meta?.field === 'dealerId'))) {
        const msg = e.code === 'VALIDATION' ? ta('signup.needDealer') : dealerErrorText(e);
        dealer.setServerError(msg);
        toast(msg);
        // Dealer approval was switched on since the flags were read: re-read them now so the
        // "Your dealer" step appears, instead of waiting up to 5 minutes.
        if (!needsDealer) void refreshAppConfig();
      } else if (e instanceof ApiError && (e.code === 'FEATURE_OFF' || e.code === 'RATE_LIMITED')) {
        toast(dealerErrorText(e));
        if (e.code === 'FEATURE_OFF') void refreshAppConfig();
      } else {
        const f = registerErrorToast(e, t, { role: 'ELECTRICIAN', details });
        if (f === 'pincode' || f === 'city') setErrors({ [f]: (e as Error).message });
      }
    },
  });

  const send = () =>
    register.mutate({
      ...details,
      verificationToken,
      ...loc,
      city: loc.city.trim(),
      language,
      ...(needsDealer && dealer.found ? { dealerId: dealer.found.publicId } : {}),
    });

  const submit = () => {
    const e: Errors<'pincode' | 'city'> = {};
    if (!isPincode(loc.pincode)) e.pincode = t('errors.pincodeInvalid');
    if (!loc.city.trim()) e.city = t('errors.required');
    setErrors(e);
    if (Object.keys(e).length) return;
    if (needsDealer) {
      if (!dealer.found) {
        dealer.setServerError(dealer.message ?? ta('signup.needDealer'));
        return;
      }
      setConfirming(true);
      return;
    }
    send();
  };

  const found = dealer.found;
  return (
    <Screen
      header={<SignupHeader step={4} />}
      contentStyle={styles.content}
      footer={
        <ActionBar>
          <Button
            label={t('electrician.submit')}
            onPress={submit}
            loading={register.isPending}
            disabled={!terms || (needsDealer && (!found || Boolean(dealer.message)))}
          />
        </ActionBar>
      }
    >
      <PageTitle title={t('electrician.title')} subtitle={t('electrician.subtitle')} />
      <LocationFields
        value={loc}
        onChange={(patch) => {
          setLoc((s) => ({ ...s, ...patch }));
          setErrors({});
        }}
        errors={errors}
      />
      <SelectField
        label={t('electrician.language')}
        value={language}
        options={LANGS}
        onChange={(l) => setLanguage(l as Lang)}
        display={(l) => t(`common:languageNames.${l}`)}
      />
      {needsDealer ? (
        <View style={styles.section}>
          <View style={styles.sectionHead}>
            <Txt s={20} w={800} accessibilityRole="header">
              {ta('signup.sectionTitle')}
            </Txt>
            <Txt s={14} lh={1.5} c={colors.ink2}>
              {ta('signup.sectionBody')}
            </Txt>
          </View>
          <DealerPickerField picker={dealer} />
        </View>
      ) : null}
      <TermsCheckbox checked={terms} onChange={setTerms} />
      <ConfirmSheet
        visible={confirming && Boolean(found)}
        onClose={() => setConfirming(false)}
        title={ta('signup.confirmTitle')}
        subtitle={
          found ? ta('signup.confirmBody', { dealer: found.name, id: found.publicId, location: found.location }) : undefined
        }
        confirmLabel={ta('signup.confirmYes')}
        cancelLabel={ta('signup.confirmNo')}
        loading={register.isPending}
        onConfirm={send}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 8 },
  section: { gap: 14, paddingTop: 4 },
  sectionHead: { gap: 4 },
});
