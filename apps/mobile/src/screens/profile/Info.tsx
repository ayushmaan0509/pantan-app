import { useTranslation } from 'react-i18next';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import type { ContentKey } from '@/api';
import { go } from '@/app/navigation/nav';
import { Icon, type IconName } from '@/components/icons';
import { PantanSymbol } from '@/components/illustrations';
import { TopBar } from '@/components/layout/Bars';
import { Screen } from '@/components/layout/Screen';
import { ErrorCard, Skeleton, Txt } from '@/components/ui';
import { ABOUT_COMPANY_TEXT, APP_VERSION, LEGAL_LAST_UPDATED, SOCIAL_LINKS } from '@/config/app';
import { useContent } from '@/hooks/api';
import { colors } from '@/theme';
import { contentBlocks, type TextBlock } from '@/utils/simpleText';

const BODY = '#3F3B37';

// ------------------------------------------------------------------ SocialMedia (§9.6 #68)

const SOCIAL: { key: keyof typeof SOCIAL_LINKS; icon: IconName }[] = [
  { key: 'youtube', icon: 'youtube' },
  { key: 'facebook', icon: 'users' },
  { key: 'instagram', icon: 'camera' },
  { key: 'whatsapp', icon: 'chat' },
];

export function SocialMedia() {
  const { t } = useTranslation('profile');
  return (
    <Screen header={<TopBar title={t('social.title')} />} contentStyle={styles.socialContent}>
      <Txt s={16} lh={1.5} c={colors.ink2}>
        {t('social.intro')}
      </Txt>
      {SOCIAL.map((s) => (
        <View key={s.key} style={styles.socialRow}>
          <View style={styles.socialIcon}>
            <Icon name={s.icon} size={24} color={colors.ink} />
          </View>
          <View style={styles.flex}>
            <Txt s={16} w={800}>
              {t(`social.${s.key}`)}
            </Txt>
            <Txt s={14} c={colors.ink2}>
              {t(`social.${s.key}Sub`)}
            </Txt>
          </View>
          <Pressable
            onPress={() => void Linking.openURL(SOCIAL_LINKS[s.key])}
            accessibilityRole="link"
            accessibilityLabel={`${t('social.follow')} ${t(`social.${s.key}`)}`}
            hitSlop={4}
            style={({ pressed }) => [styles.follow, pressed && styles.pressed]}
          >
            <Txt s={14} w={800} c={colors.white}>
              {t('social.follow')}
            </Txt>
          </Pressable>
        </View>
      ))}
    </Screen>
  );
}

// ------------------------------------------------------------------ About (§9.6 #69)

function LinkRow({ icon, label, onPress, last }: { icon: IconName; label: string; onPress: () => void; last?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      style={({ pressed }) => [styles.linkRow, !last && styles.divider, pressed && styles.pressed]}
    >
      <Icon name={icon} size={22} color={colors.ink2} />
      <Txt s={16} w={700} style={styles.flex}>
        {label}
      </Txt>
      <Icon name="chevronRight" size={20} color={colors.ink2} />
    </Pressable>
  );
}

export function About() {
  const { t } = useTranslation('profile');
  return (
    <Screen header={<TopBar title={t('about.title')} />} contentStyle={styles.aboutContent}>
      <View style={styles.brand}>
        <View style={styles.logoTile}>
          <PantanSymbol height={39} />
        </View>
        <Txt s={22} w={800} c={colors.white}>
          {t('about.app')}
        </Txt>
        <Txt s={14} c={colors.white} style={styles.version}>
          {t('about.version', { version: APP_VERSION })}
        </Txt>
      </View>
      <View style={styles.section}>
        <Txt s={18} w={800} accessibilityRole="header">
          {t('about.aboutPantan')}
        </Txt>
        <Txt s={15} lh={1.6} c={BODY}>
          {ABOUT_COMPANY_TEXT ?? t('about.companySample')}
        </Txt>
      </View>
      <View style={styles.section}>
        <Txt s={18} w={800} accessibilityRole="header">
          {t('about.aboutApp')}
        </Txt>
        <Txt s={15} lh={1.6} c={BODY}>
          {t('about.aboutAppText')}
        </Txt>
      </View>
      <View style={styles.links}>
        <LinkRow icon="help" label={t('about.help')} onPress={() => go('Help')} />
        <LinkRow icon="shieldCheck" label={t('about.privacy')} onPress={() => go('Privacy')} />
        <LinkRow icon="document" label={t('about.terms')} onPress={() => go('Terms')} last />
      </View>
    </Screen>
  );
}

// ------------------------------------------------------------------ Privacy & Terms (§9.6 #70)

function Legal({ kind }: { kind: Extract<ContentKey, 'privacy' | 'terms'> }) {
  const { t } = useTranslation('profile');
  const q = useContent(kind);
  return (
    <Screen header={<TopBar title={t(`legal.${kind}Title`)} />} contentStyle={styles.legalContent}>
      {q.isPending ? (
        <>
          <Skeleton width={150} height={13} radius={5} />
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={styles.legalSection}>
              <Skeleton width="45%" height={17} radius={5} />
              <Skeleton height={44} radius={6} />
            </View>
          ))}
        </>
      ) : q.isError ? (
        <ErrorCard error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <Txt s={13} c={colors.ink2}>
            {t('legal.lastUpdated', { date: q.data.lastUpdated ?? LEGAL_LAST_UPDATED })}
          </Txt>
          {q.data.isSample ? (
            <View style={styles.sample}>
              <Icon name="info" size={20} color={colors.amberText} />
              <Txt s={14} w={600} lh={1.45} c={colors.amberText} style={styles.flex}>
                {t(`legal.${kind}Sample`)}
              </Txt>
            </View>
          ) : null}
          <SimpleText blocks={contentBlocks(q.data)} />
        </>
      )}
    </Screen>
  );
}

/** One part of the text: a heading (if any) and what follows it until the next heading. */
function groupSections(blocks: TextBlock[]): { heading?: string; body: TextBlock[] }[] {
  const out: { heading?: string; body: TextBlock[] }[] = [];
  for (const b of blocks) {
    if (b.type === 'heading') out.push({ heading: b.text, body: [] });
    else if (out.length) out[out.length - 1].body.push(b);
    else out.push({ body: [b] });
  }
  return out;
}

/** ADR-0019: the admin's text: headings, paragraphs and bullet lists. */
function SimpleText({ blocks }: { blocks: TextBlock[] }) {
  return (
    <>
      {groupSections(blocks).map((sec, i) => (
        <View key={i} style={styles.legalSection}>
          {sec.heading ? (
            <Txt s={17} w={800} accessibilityRole="header">
              {sec.heading}
            </Txt>
          ) : null}
          {sec.body.map((b, j) =>
            b.type === 'bullets' ? (
              <View key={j} style={styles.bullets}>
                {b.items.map((item, k) => (
                  <View key={k} style={styles.bullet}>
                    <Txt s={15} lh={1.6} c={BODY}>
                      {'\u2022'}
                    </Txt>
                    <Txt s={15} lh={1.6} c={BODY} style={styles.flex}>
                      {item}
                    </Txt>
                  </View>
                ))}
              </View>
            ) : (
              <Txt key={j} s={15} lh={1.6} c={BODY}>
                {b.type === 'paragraph' ? b.text : ''}
              </Txt>
            ),
          )}
        </View>
      ))}
    </>
  );
}

export const Privacy = () => <Legal kind="privacy" />;
export const Terms = () => <Legal kind="terms" />;

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.8 },
  divider: { borderBottomWidth: 1, borderBottomColor: colors.line },
  socialContent: { paddingTop: 8, gap: 12 },
  socialRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderRadius: 18,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  socialIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: colors.mute,
    alignItems: 'center',
    justifyContent: 'center',
  },
  follow: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: colors.ink,
    justifyContent: 'center',
  },
  aboutContent: { paddingTop: 8, gap: 18 },
  brand: { alignItems: 'center', gap: 10, padding: 24, borderRadius: 24, backgroundColor: colors.red },
  logoTile: {
    width: 68,
    height: 68,
    borderRadius: 19,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  version: { opacity: 0.92 },
  section: { gap: 8 },
  links: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 20,
    paddingHorizontal: 18,
  },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56 },
  legalContent: { paddingTop: 8, gap: 16 },
  sample: {
    flexDirection: 'row',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: colors.amberTint,
  },
  legalSection: { gap: 6 },
  bullets: { gap: 4 },
  bullet: { flexDirection: 'row', gap: 8, paddingLeft: 4 },
});
