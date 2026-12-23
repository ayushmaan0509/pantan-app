import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { api, type RegisterDistributor } from '@/api';
import { replace } from '@/app/navigation/nav';
import { Icon } from '@/components/icons';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { Button, Field, Sheet, Txt } from '@/components/ui';
import { useApiMutation } from '@/hooks/api';
import { colors } from '@/theme';

import { PageTitle, type ScreenProps } from '../auth/shared';
import {
  cleanGstin,
  type Errors,
  isGstin,
  isPincode,
  LocationFields,
  registerErrorToast,
  SignupHeader,
  STATES,
  TermsCheckbox,
} from './parts';

const KEYS = ['companyName', 'gstin', 'address', 'pincode', 'city', 'serviceAreas'] as const;
type Key = (typeof KEYS)[number];

/**
 * SignupDistributor, step 4 (build spec §9.2 #12). GSTIN required; Service Area chips with ×
 * and "+ Add district" (input sheet); no Distributor ID field (the admin issues it).
 * Submit registers the application and replaces this step with SignupReviewDistributor.
 */
export function SignupDistributor({ route }: ScreenProps<'SignupDistributor'>) {
  const { details, verificationToken } = route.params;
  const { t } = useTranslation('signup');
  const [v, setV] = useState({
    companyName: '',
    gstin: '',
    address: '',
    pincode: '',
    city: '',
    state: STATES[0] as string,
  });
  const [areas, setAreas] = useState<string[]>([]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [district, setDistrict] = useState('');
  const [terms, setTerms] = useState(false);
  const [errors, setErrors] = useState<Errors<Key>>({});

  const set = (patch: Partial<typeof v>) => {
    setV((s) => ({ ...s, ...patch }));
    setErrors({});
  };

  const addDistrict = () => {
    const d = district.trim().replace(/\s+/g, ' ');
    if (d && !areas.some((a) => a.toLowerCase() === d.toLowerCase())) {
      setAreas((s) => [...s, d]);
      setErrors((e) => ({ ...e, serviceAreas: undefined }));
    }
    setDistrict('');
    setSheetOpen(false);
  };

  const register = useApiMutation((p: RegisterDistributor) => api.registerDistributor(p), {
    onSuccess: ({ applicationId }, p) => replace('SignupReviewDistributor', { applicationId, mobile: p.mobile }),
    onError: (e) => {
      const f = registerErrorToast(e, t, { role: 'DISTRIBUTOR', details });
      if (f && (KEYS as readonly string[]).includes(f)) setErrors({ [f]: (e as Error).message });
    },
  });

  const submit = () => {
    const e: Errors<Key> = {};
    if (!v.companyName.trim()) e.companyName = t('errors.required');
    if (!isGstin(v.gstin)) e.gstin = t('errors.gstinInvalid');
    if (!v.address.trim()) e.address = t('errors.required');
    if (!isPincode(v.pincode)) e.pincode = t('errors.pincodeInvalid');
    if (!v.city.trim()) e.city = t('errors.required');
    if (areas.length === 0) e.serviceAreas = t('errors.serviceAreaRequired');
    setErrors(e);
    if (Object.keys(e).length) return;
    register.mutate({
      ...details,
      verificationToken,
      companyName: v.companyName.trim(),
      gstin: v.gstin,
      address: v.address.trim(),
      pincode: v.pincode,
      city: v.city.trim(),
      state: v.state,
      serviceAreas: areas,
    });
  };

  return (
    <Screen
      header={<SignupHeader step={4} />}
      contentStyle={styles.content}
      footer={
        <ActionBar>
          <Button label={t('distributor.submit')} onPress={submit} loading={register.isPending} disabled={!terms} />
        </ActionBar>
      }
    >
      <PageTitle title={t('distributor.title')} subtitle={t('distributor.subtitle')} />
      <Field
        label={t('distributor.companyName')}
        icon="truck"
        value={v.companyName}
        onChangeText={(x) => set({ companyName: x })}
        autoCapitalize="words"
        error={errors.companyName}
      />
      <Field
        label={t('fields.gstin')}
        icon="document"
        placeholder={t('fields.gstinPlaceholder')}
        value={v.gstin}
        onChangeText={(x) => set({ gstin: cleanGstin(x) })}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={15}
        error={errors.gstin}
      />
      <Field
        label={t('distributor.officeAddress')}
        icon="mapPin"
        value={v.address}
        onChangeText={(x) => set({ address: x })}
        autoComplete="street-address"
        error={errors.address}
      />
      <LocationFields value={v} onChange={set} errors={errors} />

      <View style={styles.areaBlock}>
        <Txt s={15} w={700}>
          {t('distributor.serviceArea')}
        </Txt>
        <View style={styles.chips}>
          {areas.map((a) => (
            <View key={a} style={styles.chip}>
              <Txt s={15} w={700}>
                {a}
              </Txt>
              <Pressable
                onPress={() => setAreas((s) => s.filter((x) => x !== a))}
                hitSlop={8}
                style={styles.remove}
                accessibilityRole="button"
                accessibilityLabel={t('distributor.removeArea', { name: a })}
              >
                <Icon name="close" size={14} color={colors.ink} strokeWidth={2.6} />
              </Pressable>
            </View>
          ))}
          <Pressable
            onPress={() => setSheetOpen(true)}
            hitSlop={4}
            style={styles.add}
            accessibilityRole="button"
          >
            <Txt s={15} w={700}>
              {t('distributor.addDistrict')}
            </Txt>
          </Pressable>
        </View>
        {errors.serviceAreas ? (
          <Txt s={13} w={600} c={colors.red} accessibilityLiveRegion="polite">
            {errors.serviceAreas}
          </Txt>
        ) : null}
      </View>

      <TermsCheckbox checked={terms} onChange={setTerms} />

      <Sheet
        visible={sheetOpen}
        onClose={() => {
          setSheetOpen(false);
          setDistrict('');
        }}
        title={t('distributor.sheetTitle')}
      >
        <Field
          label={t('distributor.district')}
          icon="mapPin"
          value={district}
          onChangeText={setDistrict}
          autoCapitalize="words"
          autoFocus
          returnKeyType="done"
          onSubmitEditing={addDistrict}
        />
        <Button label={t('distributor.add')} onPress={addDistrict} disabled={!district.trim()} style={styles.sheetBtn} />
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 8 },
  areaBlock: { gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 40,
    paddingLeft: 14,
    paddingRight: 8,
    borderRadius: 999,
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.fieldBorder,
  },
  remove: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.mute,
    alignItems: 'center',
    justifyContent: 'center',
  },
  add: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#B8B0A7',
    justifyContent: 'center',
  },
  sheetBtn: { marginTop: 6 },
});
