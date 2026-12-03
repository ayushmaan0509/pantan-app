import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { api, type Lang } from '@/api';
import { goBack } from '@/app/navigation/nav';
import { TopBar } from '@/components/layout/Bars';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { Button, Txt } from '@/components/ui';
import { useApiMutation } from '@/hooks/api';
import { usePrefs } from '@/store/prefs';
import { useSession } from '@/store/session';
import { toast } from '@/store/ui';
import { colors, radii } from '@/theme';

const LANGS: Lang[] = ['en', 'bn', 'hi'];

/**
 * Language (build spec §9.6 #65, shared). Opened from Welcome (logged out) or Profile / the
 * side menu (logged in); Save applies it app-wide (App.tsx watches prefs), saves it to the
 * profile when logged in, and goes back to wherever it was opened from.
 */
export function Language() {
  const { t } = useTranslation('auth');
  const current = usePrefs((s) => s.language);
  const loggedIn = useSession((s) => Boolean(s.session));
  const [lang, setLang] = useState<Lang>(current);

  const apply = (l: Lang) => {
    usePrefs.getState().setLanguage(l);
    goBack();
  };
  const save = useApiMutation((l: Lang) => api.updateProfile({ language: l }), {
    onSuccess: (_p, l) => apply(l),
    onError: () => toast(t('common:errors.generic')),
  });

  return (
    <Screen
      header={<TopBar title={t('language.title')} />}
      contentStyle={styles.content}
      footer={
        <ActionBar>
          <Button
            label={t('language.save')}
            loading={save.isPending}
            onPress={() => (loggedIn ? save.mutate(lang) : apply(lang))}
          />
        </ActionBar>
      }
    >
      <Txt s={16} lh={1.5} c={colors.ink2}>
        {t('language.subtitle')}
      </Txt>
      <View style={styles.list} accessibilityRole="radiogroup" accessibilityLabel={t('language.legend')}>
        {LANGS.map((l) => {
          const on = l === lang;
          return (
            <Pressable
              key={l}
              onPress={() => setLang(l)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              style={[styles.card, on && styles.cardOn]}
            >
              <View style={styles.glyph}>
                <Txt s={24} w={800}>
                  {t(`language.${l}Glyph`)}
                </Txt>
              </View>
              <View style={styles.text}>
                <Txt s={19} w={800}>
                  {t(`language.${l}Name`)}
                </Txt>
                <Txt s={14} c={colors.ink2}>
                  {t(`language.${l}Sub`)}
                </Txt>
              </View>
              <View style={[styles.dot, on && styles.dotOn]}>{on ? <View style={styles.dotInner} /> : null}</View>
            </Pressable>
          );
        })}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 8 },
  list: { gap: 12 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: radii.card,
    backgroundColor: colors.white,
    borderWidth: 2,
    borderColor: colors.line,
  },
  cardOn: { borderColor: colors.red, backgroundColor: colors.redTint },
  glyph: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: colors.mute,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, gap: 2 },
  dot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: colors.dotInactive,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotOn: { borderColor: colors.red },
  dotInner: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.red },
});
