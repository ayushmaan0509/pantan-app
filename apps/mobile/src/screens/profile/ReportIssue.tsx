import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { api, type LocalFile } from '@/api';
import { goBack } from '@/app/navigation/nav';
import type { AppParamList } from '@/app/navigation/routes';
import { Icon } from '@/components/icons';
import { TopBar } from '@/components/layout/Bars';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { Button, Txt } from '@/components/ui';
import { useApiMutation } from '@/hooks/api';
import { toast } from '@/store/ui';
import { colors, fontFamily } from '@/theme';

type Props = NativeStackScreenProps<AppParamList, 'ReportIssue'>;

const CATEGORIES = ['points', 'qr', 'redemption', 'other'] as const;
type CategoryKey = (typeof CATEGORIES)[number];

/** Accepts a key ('redemption') or the English label ('Redemption') from callers. */
function categoryFromParam(p: string | undefined, label: (k: CategoryKey) => string): CategoryKey {
  if (!p) return 'points';
  const low = p.toLowerCase();
  return CATEGORIES.find((k) => k === low || label(k).toLowerCase() === low) ?? 'other';
}

/** Report a problem (build spec §9.6 #67): pre-fill from params, submit → toast → back. */
export function ReportIssue({ route }: Props) {
  const { t } = useTranslation('profile');
  const label = (k: CategoryKey) => t(`report.categories.${k}`);
  const [category, setCategory] = useState<CategoryKey>(() => categoryFromParam(route.params?.category, label));
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [photo, setPhoto] = useState<LocalFile | undefined>(route.params?.photo);
  const [focused, setFocused] = useState(false);

  const submit = useApiMutation(
    () =>
      api.submitIssue({
        // The English label is the ticket category the admin sees.
        category: t(`report.categories.${category}`, { lng: 'en' }),
        text: text.trim(),
        photo,
        refId: route.params?.refId,
      }),
    {
      onSuccess: (r) => {
        toast(t('report.ticket', { id: r.ticketId.replace(/^#/, '') }));
        goBack();
      },
      onError: () => toast(t('report.failed')),
    },
  );

  const pickPhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
    const a = res.canceled ? undefined : res.assets[0];
    if (a) {
      setPhoto({
        uri: a.uri,
        name: a.fileName ?? `photo-${a.uri.split('/').pop() ?? 'image'}`,
        mimeType: a.mimeType ?? 'image/jpeg',
        size: a.fileSize,
      });
    }
  };

  const onSubmit = () => {
    if (!text.trim()) {
      setError(t('report.textRequired'));
      return;
    }
    submit.mutate();
  };

  return (
    <Screen
      header={<TopBar title={t('report.title')} />}
      contentStyle={styles.content}
      footer={
        <ActionBar>
          <Button label={t('report.submit')} onPress={onSubmit} loading={submit.isPending} />
        </ActionBar>
      }
    >
      <View style={styles.group}>
        <Txt s={15} w={700}>
          {t('report.about')}
        </Txt>
        <View style={styles.chips} accessibilityRole="radiogroup">
          {CATEGORIES.map((k) => {
            const on = k === category;
            return (
              <Pressable
                key={k}
                onPress={() => setCategory(k)}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                style={[styles.chip, on && styles.chipOn]}
              >
                <Txt s={15} w={700} c={on ? colors.white : colors.ink}>
                  {label(k)}
                </Txt>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.fieldGroup}>
        <Txt s={15} w={700}>
          {t('report.what')}
        </Txt>
        <TextInput
          allowFontScaling={false}
          multiline
          numberOfLines={5}
          textAlignVertical="top"
          value={text}
          onChangeText={(v) => {
            setText(v);
            setError(null);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={t('report.placeholder')}
          placeholderTextColor={colors.placeholder}
          accessibilityLabel={t('report.what')}
          style={[styles.textarea, focused && styles.textareaFocused, error ? styles.textareaError : null]}
        />
        {error ? (
          <Txt s={13} w={600} c={colors.red} accessibilityLiveRegion="polite">
            {error}
          </Txt>
        ) : null}
      </View>

      {photo ? (
        <View style={styles.photoChip}>
          <Image source={{ uri: photo.uri }} style={styles.thumb} accessibilityIgnoresInvertColors />
          <Txt s={15} w={700} numberOfLines={1} style={styles.flex}>
            {photo.name}
          </Txt>
          <Pressable
            onPress={() => setPhoto(undefined)}
            accessibilityRole="button"
            accessibilityLabel={t('report.removePhoto')}
            style={styles.remove}
          >
            <Icon name="close" size={20} color={colors.ink2} strokeWidth={2.4} />
          </Pressable>
        </View>
      ) : (
        <Pressable
          onPress={pickPhoto}
          accessibilityRole="button"
          style={({ pressed }) => [styles.addPhoto, pressed && styles.pressed]}
        >
          <Icon name="camera" size={22} color={colors.ink} />
          <Txt s={16} w={700}>
            {t('report.addPhoto')}
          </Txt>
        </Pressable>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 8, gap: 18 },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.8 },
  group: { gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: colors.fieldBorder,
    backgroundColor: colors.white,
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  fieldGroup: { gap: 6 },
  textarea: {
    minHeight: 14 * 2 + 16 * 1.5 * 5,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.fieldBorder,
    backgroundColor: colors.white,
    fontSize: 16,
    lineHeight: 24,
    fontFamily: fontFamily[400],
    color: colors.ink,
  },
  textareaFocused: { borderColor: colors.ink },
  textareaError: { borderColor: colors.red },
  addPhoto: {
    height: 56,
    borderRadius: 16,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#B8B0A7',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  photoChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 8,
    paddingRight: 4,
    borderRadius: 16,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  thumb: { width: 40, height: 40, borderRadius: 10, backgroundColor: colors.mute },
  remove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
