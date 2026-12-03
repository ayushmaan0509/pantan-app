import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import type { OfferDetail as Offer } from '@/api';
import { go } from '@/app/navigation/nav';
import type { AppParamList } from '@/app/navigation/routes';
import { ContentError, PausedCard } from '@/components/domain/content/ContentStates';
import { useNow } from '@/components/domain/home';
import { Icon, type IconName } from '@/components/icons';
import { TopBar } from '@/components/layout/Bars';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { Button, Row, Rows, Skeleton, Txt } from '@/components/ui';
import { useFeature, useOffer } from '@/hooks/api';
import { useRole } from '@/store/session';
import { colors } from '@/theme';

type Props = NativeStackScreenProps<AppParamList, 'OfferDetail'>;

/** Row icons in the HTML's order: Eligible products, Reward, Where. */
const ROW_ICONS: IconName[] = ['tag', 'star', 'store'];

/** Offer Details (BS §9.6 #61), driven by the offer id. CTA by role. */
export function OfferDetail({ route }: Props) {
  const { t } = useTranslation('home');
  const role = useRole() ?? 'ELECTRICIAN';
  // The `offers` switch pauses offers (ADR-0012 §4); the server refuses them then, so don't ask.
  const on = useFeature('offers');
  const q = useOffer(route.params.id, { enabled: on });

  const cta =
    role === 'ELECTRICIAN' ? (
      <Button icon="scan" label={t('offerDetail.startScanning')} onPress={() => go('Scan')} />
    ) : (
      <Button
        icon="scan"
        label={t('offerDetail.showMyQr')}
        onPress={() => (role === 'DEALER' ? go('DealerQR') : go('DistQR'))}
      />
    );

  return (
    <Screen
      header={<TopBar title={t('offerDetail.title')} />}
      footer={q.data && on ? <ActionBar>{cta}</ActionBar> : undefined}
      contentStyle={styles.content}
    >
      {!on ? (
        <PausedCard area="offers" />
      ) : q.isPending ? (
        <OfferSkeleton />
      ) : q.isError || !q.data ? (
        <ContentError error={q.error} onRetry={() => void q.refetch()} area="offers" gone="offer" />
      ) : (
        <OfferBody offer={q.data} />
      )}
    </Screen>
  );
}

function EndsPill({ endsAt }: { endsAt: string }) {
  const { t } = useTranslation('home');
  const clock = useNow(60_000);
  const ms = new Date(endsAt).getTime() - clock.getTime();
  const days = Math.floor(ms / 86_400_000);
  const label =
    ms <= 0
      ? t('offerDetail.ended')
      : days === 0
        ? t('offerDetail.endsToday')
        : days === 1
          ? t('offerDetail.endsInDay')
          : t('offerDetail.endsInDays', { count: days });
  return (
    <View style={styles.endsPill}>
      <Icon name="clock" size={13} color={colors.amberText} strokeWidth={2.6} />
      <Txt s={11} w={800} ls={0.1} c={colors.amberText}>
        {label}
      </Txt>
    </View>
  );
}

function OfferBody({ offer }: { offer: Offer }) {
  const { t } = useTranslation('home');
  const rules = offer.rules.trim().replace(/\.$/, '');
  return (
    <>
      <View style={styles.hero}>
        <View style={styles.heroText}>
          {offer.endsAt ? <EndsPill endsAt={offer.endsAt} /> : null}
          <Txt s={23} w={800} lh={1.12} ls={-0.01} c={colors.white} accessibilityRole="header">
            {offer.title}
          </Txt>
          <Txt s={14} lh={1.4} c="#D8D2CB">
            {offer.subtitle}
          </Txt>
          <View style={styles.valid}>
            <Txt s={14} w={800} c={colors.white} numberOfLines={1}>
              {offer.validText}
            </Txt>
          </View>
        </View>
        <View style={styles.coinCol} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={styles.coin}>
            <Txt s={48} w={800} lh={1} ls={-0.03} c={colors.white} numberOfLines={1}>
              {offer.coinBig}
            </Txt>
            <Txt s={12} w={800} ls={0.12} c={colors.white}>
              {offer.coinSmall}
            </Txt>
          </View>
        </View>
      </View>

      {offer.rows.length > 0 ? (
        <Rows>
          {offer.rows.map((r, i) => (
            <Row
              key={r.label}
              icon={ROW_ICONS[i] ?? 'info'}
              label={r.label}
              value={r.value}
              last={i === offer.rows.length - 1}
            />
          ))}
        </Rows>
      ) : null}

      {offer.steps.length > 0 ? (
        <View style={styles.steps}>
          <Txt s={18} w={800} accessibilityRole="header">
            {t('offerDetail.howTo')}
          </Txt>
          {offer.steps.map((s, i) => (
            <View key={i} style={styles.step}>
              <View style={styles.stepNum}>
                <Txt s={15} w={800} c={colors.red}>
                  {String(i + 1)}
                </Txt>
              </View>
              <Txt s={15} lh={1.45} style={styles.flex}>
                {s}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}

      <Txt s={13} lh={1.5} c={colors.ink2}>
        {t('offerDetail.rules', { rules })}
        <Txt s={13} lh={1.5} w={700} c={colors.red} onPress={() => go('Terms')} accessibilityRole="link">
          {t('offerDetail.terms')}
        </Txt>
        {t('offerDetail.rulesEnd')}
      </Txt>
    </>
  );
}

function OfferSkeleton() {
  return (
    <>
      <Skeleton height={226} radius={22} />
      <Skeleton height={166} radius={20} />
      <Skeleton width={180} height={24} radius={8} />
      <Skeleton height={32} radius={16} />
      <Skeleton height={32} radius={16} />
      <Skeleton height={32} radius={16} />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingTop: 8 },
  hero: {
    height: 226,
    borderRadius: 22,
    padding: 20,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 14,
    backgroundColor: '#24211F',
  },
  heroText: { flex: 1, minWidth: 0, gap: 7 },
  endsPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6,
    backgroundColor: colors.amberTint,
  },
  valid: {
    marginTop: 'auto',
    alignSelf: 'flex-start',
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 999,
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  coinCol: { width: 116, alignItems: 'center', justifyContent: 'center' },
  coin: {
    width: 112,
    height: 112,
    borderRadius: 56,
    backgroundColor: colors.red,
    alignItems: 'center',
    justifyContent: 'center',
  },
  steps: { gap: 10 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepNum: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.redTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
