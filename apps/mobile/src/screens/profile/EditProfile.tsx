import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Pressable, StyleSheet, View } from 'react-native';

import { api, type UserProfile } from '@/api';
import { goBack } from '@/app/navigation/nav';
import { Icon } from '@/components/icons';
import { TopBar } from '@/components/layout/Bars';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { Button, ErrorCard, Field, SelectField, Skeleton, Txt } from '@/components/ui';
import { useApiMutation, useMe } from '@/hooks/api';
import { toast } from '@/store/ui';
import { colors } from '@/theme';
import { initials } from '@/utils/format';

import { profileDisplayName } from './Profile';

type Form = { name: string; email: string; pincode: string; city: string; state: string; photoUri?: string };
type Errors = Partial<Record<'name' | 'email' | 'pincode' | 'city', string>>;

const fromProfile = (me: UserProfile): Form => ({
  name: me.name,
  email: me.email ?? '',
  pincode: me.pincode,
  city: me.city,
  state: me.state,
  photoUri: me.photoUri,
});

/** "9876543210" → "98765 43210" (the HTML's locked mobile value). */
const spacedMobile = (m: string) => `${m.slice(0, 5)} ${m.slice(5)}`;

/** Edit profile (build spec §9.6 #64): Save → api.updateProfile → toast → back. */
export function EditProfile() {
  const me = useMe();
  // Remount the form once the profile arrives so it starts from the saved values.
  return <EditForm key={me.data ? 'ready' : 'loading'} me={me} />;
}

function EditForm({ me }: { me: ReturnType<typeof useMe> }) {
  const { t } = useTranslation('profile');
  const [form, setForm] = useState<Form | null>(() => (me.data ? fromProfile(me.data) : null));
  const [errors, setErrors] = useState<Errors>({});

  const save = useApiMutation((f: Form) =>
    api.updateProfile({
      name: f.name.trim(),
      email: f.email.trim() || undefined,
      pincode: f.pincode,
      city: f.city.trim(),
      state: f.state,
      photoUri: f.photoUri,
    }),
    {
      onSuccess: () => {
        toast(t('edit.saved'));
        goBack();
      },
      onError: () => toast(t('edit.failed')),
    },
  );

  const set = (k: keyof Form) => (v: string) => {
    setForm((f) => (f ? { ...f, [k]: v } : f));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const pickPhoto = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      toast(t('edit.photoPermission'));
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    if (!res.canceled && res.assets[0]) setForm((f) => (f ? { ...f, photoUri: res.assets[0].uri } : f));
  };

  const submit = () => {
    if (!form) return;
    const e: Errors = {};
    if (!form.name.trim()) e.name = t('edit.nameRequired');
    if (form.email.trim() && !/^\S+@\S+\.\S+$/.test(form.email.trim())) e.email = t('edit.emailInvalid');
    if (!/^\d{6}$/.test(form.pincode)) e.pincode = t('edit.pincodeInvalid');
    if (!form.city.trim()) e.city = t('edit.cityRequired');
    setErrors(e);
    if (Object.keys(e).length === 0) save.mutate(form);
  };

  const states = t('states', { returnObjects: true }) as string[];
  const stateOptions = form && !states.includes(form.state) ? [form.state, ...states] : states;

  return (
    <Screen
      header={<TopBar title={t('edit.title')} />}
      contentStyle={styles.content}
      footer={
        <ActionBar>
          <Button label={t('edit.save')} onPress={submit} loading={save.isPending} disabled={!form} />
        </ActionBar>
      }
    >
      {me.isError && !form ? (
        <ErrorCard error={me.error} onRetry={() => void me.refetch()} />
      ) : !form || !me.data ? (
        <>
          <View style={styles.avatarWrap}>
            <Skeleton width={92} height={92} radius={46} />
            <Skeleton width={110} height={18} radius={6} />
          </View>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={styles.fieldSkel}>
              <Skeleton width={110} height={15} radius={5} />
              <Skeleton height={56} radius={14} />
            </View>
          ))}
        </>
      ) : (
        <>
          <View style={styles.avatarWrap}>
            <Pressable onPress={pickPhoto} accessibilityRole="button" accessibilityLabel={t('edit.changePhoto')}>
              <View style={styles.avatar}>
                {form.photoUri ? (
                  <Image source={{ uri: form.photoUri }} style={styles.avatarImg} accessibilityIgnoresInvertColors />
                ) : (
                  <Txt s={32} w={800} c={colors.red}>
                    {initials(profileDisplayName(me.data))}
                  </Txt>
                )}
              </View>
              <View style={styles.camera}>
                <Icon name="camera" size={16} color={colors.white} strokeWidth={2.2} />
              </View>
            </Pressable>
            <Pressable onPress={pickPhoto} accessibilityRole="button" style={styles.changeBtn}>
              <Txt s={15} w={800} c={colors.red}>
                {t('edit.changePhoto')}
              </Txt>
            </Pressable>
          </View>

          <Field
            label={t('edit.fullName')}
            icon="user"
            value={form.name}
            onChangeText={set('name')}
            autoCapitalize="words"
            error={errors.name}
          />

          <Field
            label={t('edit.mobile')}
            value={spacedMobile(me.data.mobile)}
            editable={false}
            hint={t('edit.mobileHint')}
            prefix={
              <View style={styles.prefix}>
                <Txt s={17} w={700}>
                  +91
                </Txt>
              </View>
            }
            right={
              me.data.mobileVerified ? (
                <View style={styles.verified}>
                  <Icon name="shieldCheck" size={15} color={colors.greenText} strokeWidth={2.4} />
                  <Txt s={13} w={800} c={colors.greenText}>
                    {t('edit.verified')}
                  </Txt>
                </View>
              ) : undefined
            }
          />

          <Field
            label={t('edit.email')}
            icon="mail"
            value={form.email}
            onChangeText={set('email')}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            error={errors.email}
          />

          <View style={styles.twoCol}>
            <Field
              label={t('edit.pincode')}
              value={form.pincode}
              onChangeText={(v) => set('pincode')(v.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              maxLength={6}
              error={errors.pincode}
              style={styles.col}
            />
            <Field
              label={t('edit.city')}
              value={form.city}
              onChangeText={set('city')}
              autoCapitalize="words"
              error={errors.city}
              style={styles.col}
            />
          </View>

          <SelectField label={t('edit.state')} value={form.state} options={stateOptions} onChange={set('state')} />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 8, gap: 16 },
  avatarWrap: { alignItems: 'center', gap: 10, paddingTop: 8, paddingBottom: 4 },
  avatar: {
    width: 92,
    height: 92,
    borderRadius: 46,
    backgroundColor: colors.redTint,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImg: { width: 92, height: 92 },
  camera: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.ink,
    borderWidth: 3,
    borderColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  changeBtn: { height: 40, paddingHorizontal: 12, justifyContent: 'center' },
  prefix: {
    height: '100%',
    justifyContent: 'center',
    paddingRight: 12,
    marginRight: 2,
    borderRightWidth: 1,
    borderRightColor: colors.line,
  },
  verified: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  twoCol: { flexDirection: 'row', gap: 12 },
  col: { flex: 1, minWidth: 0 },
  fieldSkel: { gap: 6 },
});
