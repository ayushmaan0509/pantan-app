import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { api, type PartnerSummary, type RegisterDealer } from '@/api';
import { replace } from '@/app/navigation/nav';
import { Icon } from '@/components/icons';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { Button, Field, Txt } from '@/components/ui';
import { useApiMutation, useDistributorLookup } from '@/hooks/api';
import { colors } from '@/theme';
import { normaliseCode } from '@/utils/qr';

import { apiCode, PageTitle, type ScreenProps } from '../auth/shared';
import {
  cleanGstin,
  type Errors,
  FieldLabel,
  isGstin,
  isPincode,
  LocationFields,
  registerErrorToast,
  SignupHeader,
  STATES,
  TermsCheckbox,
} from './parts';

const KEYS = ['shopName', 'gstin', 'address', 'pincode', 'city'] as const;
type Key = (typeof KEYS)[number];

const LOOKUP_DEBOUNCE_MS = 400;

/**
 * SignupDealer, step 4 (build spec §9.2 #10, §10.4). The Distributor ID is looked up 400 ms
 * after typing stops; Create Account stays disabled until an active distributor is found and
 * the terms are accepted. Registers, then replaces this step with SignupReview.
 */
export function SignupDealer({ route }: ScreenProps<'SignupDealer'>) {
  const { details, verificationToken } = route.params;
  const { t } = useTranslation('signup');
  const [v, setV] = useState({
    shopName: '',
    gstin: '',
    address: '',
    pincode: '',
    city: '',
    state: STATES[0] as string,
    distributorId: '',
  });
  const [terms, setTerms] = useState(false);
  const [errors, setErrors] = useState<Errors<Key>>({});

  const typedId = normaliseCode(v.distributorId);
  const [lookupId, setLookupId] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setLookupId(typedId), LOOKUP_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [typedId]);
  const lookup = useDistributorLookup(lookupId);
  const settled = lookupId === typedId && typedId.length > 0;
  const found: PartnerSummary | undefined = settled && lookup.isSuccess ? lookup.data : undefined;
  const lookupError = settled && lookup.isError ? apiCode(lookup.error) : undefined;
  const lookupMessage =
    lookupError === 'NOT_FOUND'
      ? t('dealer.notFound')
      : lookupError === 'NOT_ACTIVE'
        ? t('dealer.notActive')
        : lookupError
          ? t('common:errors.generic')
          : null;

  const set = (patch: Partial<typeof v>) => {
    setV((s) => ({ ...s, ...patch }));
    setErrors({});
  };

  const register = useApiMutation((p: RegisterDealer) => api.registerDealer(p), {
    onSuccess: (session, p) =>
      replace('SignupReview', {
        session,
        username: p.username,
        distributorName: found?.name ?? '',
        distributorId: p.distributorId,
      }),
    onError: (e) => {
      const f = registerErrorToast(e, t, { role: 'DEALER', details });
      if (f && (KEYS as readonly string[]).includes(f)) setErrors({ [f]: (e as Error).message });
    },
  });

  const submit = () => {
    if (!found) return;
    const e: Errors<Key> = {};
    if (!v.shopName.trim()) e.shopName = t('errors.required');
    if (v.gstin && !isGstin(v.gstin)) e.gstin = t('errors.gstinInvalid');
    if (!v.address.trim()) e.address = t('errors.required');
    if (!isPincode(v.pincode)) e.pincode = t('errors.pincodeInvalid');
    if (!v.city.trim()) e.city = t('errors.required');
    setErrors(e);
    if (Object.keys(e).length) return;
    register.mutate({
      ...details,
      verificationToken,
      shopName: v.shopName.trim(),
      gstin: v.gstin || undefined,
      address: v.address.trim(),
      pincode: v.pincode,
      city: v.city.trim(),
      state: v.state,
      distributorId: found.publicId,
    });
  };

  return (
    <Screen
      header={<SignupHeader step={4} />}
      contentStyle={styles.content}
      footer={
        <ActionBar>
          <Button
            label={t('dealer.submit')}
            onPress={submit}
            loading={register.isPending}
            disabled={!found || !terms}
          />
        </ActionBar>
      }
    >
      <PageTitle title={t('dealer.title')} subtitle={t('dealer.subtitle')} />
      <Field
        label={t('dealer.shopName')}
        icon="store"
        value={v.shopName}
        onChangeText={(x) => set({ shopName: x })}
        autoCapitalize="words"
        error={errors.shopName}
      />
      <View style={styles.labelled}>
        <FieldLabel label={t('fields.gstin')} optional />
        <Field
          icon="document"
          accessibilityLabel={t('fields.gstin')}
          placeholder={t('fields.gstinPlaceholder')}
          value={v.gstin}
          onChangeText={(x) => set({ gstin: cleanGstin(x) })}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={15}
          error={errors.gstin}
        />
      </View>
      <Field
        label={t('dealer.shopAddress')}
        icon="mapPin"
        value={v.address}
        onChangeText={(x) => set({ address: x })}
        autoComplete="street-address"
        error={errors.address}
      />
      <LocationFields value={v} onChange={set} errors={errors} />
      <Field
        label={t('dealer.distributorId')}
        icon="idCard"
        value={v.distributorId}
        onChangeText={(x) => set({ distributorId: x.toUpperCase() })}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={8}
        hint={t('dealer.distributorHint')}
      />
      {found ? (
        <View style={styles.found} accessibilityLiveRegion="polite">
          <View style={styles.foundIcon}>
            <Icon name="truck" size={22} color={colors.ink} />
          </View>
          <View style={styles.foundText}>
            <Txt s={16} w={700}>
              {found.name}
            </Txt>
            <Txt s={13} c="#3F5C48">
              {(found.serviceAreas ?? [found.location]).join(', ')}
            </Txt>
          </View>
          <View style={styles.foundChip}>
            <Icon name="check" size={16} color={colors.greenText} strokeWidth={2.8} />
            <Txt s={13} w={800} c={colors.greenText}>
              {t('dealer.found')}
            </Txt>
          </View>
        </View>
      ) : lookupMessage ? (
        <Txt s={13} w={600} c={colors.red} style={styles.lookupError} accessibilityLiveRegion="polite">
          {lookupMessage}
        </Txt>
      ) : null}
      <TermsCheckbox checked={terms} onChange={setTerms} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 8 },
  labelled: { gap: 6 },
  found: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: -6,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: colors.greenTint,
    borderWidth: 1.5,
    borderColor: colors.greenBorder,
  },
  foundIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  foundText: { flex: 1, gap: 2 },
  foundChip: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  lookupError: { marginTop: -6 },
});
