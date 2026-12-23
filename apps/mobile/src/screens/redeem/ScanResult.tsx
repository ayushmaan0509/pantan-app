import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { api, ApiError, now } from '@/api';
import { go, goBack, goHome, replace } from '@/app/navigation/nav';
import type { AppParamList } from '@/app/navigation/routes';
import { WorthLine } from '@/components/domain/redeem/BalanceCard';
import { popTo, toTab, useBackGoesHome } from '@/components/domain/redeem/nav';
import { ignoreScannedCode } from '@/components/domain/redeem/Scanner';
import { useMutationErrorToast, ResultScreen } from '@/components/domain/redeem/Results';
import { Icon } from '@/components/icons';
import { ProductIcon } from '@/components/illustrations';
import { TopBar } from '@/components/layout/Bars';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { Button, ErrorCard, Hero, Row, Rows, Skeleton, Txt, VerifiedBanner } from '@/components/ui';
import { MIN_REDEEM_ELECTRICIAN } from '@/config/app';
import {
  refreshAppConfig,
  useApiMutation,
  useBoxScanPreview,
  useClaimBoxPoints,
  useFeature,
  useProductScanPreview,
  useWallet,
} from '@/hooks/api';
import { feedback } from '@/services/feedback';
import { toast } from '@/store/ui';
import { colors } from '@/theme';
import { dayMonth, dayMonthTime, groupIN, inr, roundHundredBelow } from '@/utils/format';

// ------------------------------------------------------------------ ScanResult

/**
 * "Product Found" (BS §9.3 #18): preview of the points, then Add N Points claims them.
 * `box` (ADR-0013 §1): the dealer's box code, "Box Found", his own points for the box.
 */
export function ScanResult({ route }: NativeStackScreenProps<AppParamList, 'ScanResult'>) {
  const { t } = useTranslation('redeem');
  const ta = useTranslation('approval').t;
  const { code } = route.params;
  const box = Boolean(route.params.box);
  // Stop watching the preview once claiming: after the claim the code reads ALREADY_USED.
  const [claiming, setClaiming] = useState(false);
  const productQ = useProductScanPreview(code, { enabled: !box && !claiming });
  const boxQ = useBoxScanPreview(code, { enabled: box && !claiming });
  const q = box ? boxQ : productQ;
  const onError = useMutationErrorToast();
  const onClaimError = (e: Error) => {
    setClaiming(false);
    if (e instanceof ApiError && ['FEATURE_OFF', 'WRONG_CODE_KIND', 'ALREADY_USED', 'NOT_ELIGIBLE', 'INVALID'].includes(e.code))
      feedback.error();
    if (e instanceof ApiError && e.code === 'FEATURE_OFF') {
      toast(box ? ta('paused.boxScanning') : ta('paused.scanning'));
      // Re-read the flags so the scanner shows its paused card on the way back.
      void refreshAppConfig();
    } else if (e instanceof ApiError && e.code === 'WRONG_CODE_KIND')
      toast(box ? ta('wrongKind.productForDealer') : ta('wrongKind.boxForElectrician'));
    else onError(e);
  };
  const claimProduct = useApiMutation((qrId: string) => api.claimProductPoints(qrId), {
    onSuccess: (c) => {
      feedback.success();
      // Back on the scanner, the label still in view would otherwise read "already used".
      ignoreScannedCode(code);
      replace('ClaimSubmitted', {
        credited: c.credited,
        productName: c.product.name,
        bonus: c.bonus?.points,
        bonusTitle: c.bonus?.title,
      });
    },
    onError: onClaimError,
  });
  const claimBox = useClaimBoxPoints({
    onSuccess: (c) => {
      feedback.success();
      ignoreScannedCode(code);
      replace('ClaimSubmitted', { credited: c.credited, productName: c.product.name, box: true });
    },
    onError: onClaimError,
  });
  const claim = box ? claimBox : claimProduct;

  // The code was used in the meantime (or the link was stale): show the scan error instead.
  const err = q.error;
  useEffect(() => {
    if (claiming || q.data || !(err instanceof ApiError)) return;
    const boxFlag = box ? { box: true } : {};
    if (['ALREADY_USED', 'NOT_ELIGIBLE', 'INVALID', 'WRONG_CODE_KIND'].includes(err.code)) feedback.error();
    if (err.code === 'ALREADY_USED') {
      const m = err.meta ?? {};
      replace('ScanError', {
        code,
        reason: 'ALREADY_USED',
        usedAt: typeof m.usedAt === 'string' ? m.usedAt : undefined,
        byYou: Boolean(m.byYou),
        productName: typeof m.productName === 'string' ? m.productName : undefined,
        ...boxFlag,
      });
    } else if (err.code === 'NOT_ELIGIBLE' || err.code === 'INVALID') {
      replace('ScanError', { code, reason: err.code, ...boxFlag });
    } else if (err.code === 'WRONG_CODE_KIND') {
      toast(box ? ta('wrongKind.productForDealer') : ta('wrongKind.boxForElectrician'));
      goBack();
    }
  }, [err, claiming, q.data, code, box, ta]);

  const p = q.data;
  return (
    <Screen
      header={<TopBar title={box ? ta('box.resultTitle') : t('result.title')} />}
      contentStyle={styles.content}
      footer={
        <ActionBar>
          <Button
            label={t('result.add', { points: groupIN(p?.points ?? 0) })}
            icon="star"
            disabled={!p}
            loading={claim.isPending}
            onPress={() => {
              if (!p) return;
              setClaiming(true);
              claim.mutate(p.qrId);
            }}
          />
          <Button
            label={box ? ta('box.scanDifferent') : t('result.scanDifferent')}
            variant="link"
            onPress={() => (box ? popTo('DealerBoxScan') : popTo('Scan'))}
          />
        </ActionBar>
      }
    >
      {p ? (
        <>
          <VerifiedBanner label={t('result.verified')} />
          <Pressable
            onPress={() => go('ProductDetail', { id: p.product.id })}
            accessibilityRole="button"
            style={({ pressed }) => [styles.card, styles.product, pressed && styles.pressed]}
          >
            <View style={styles.well}>
              <ProductIcon kind={p.product.kind} size={76} />
            </View>
            <View style={styles.productText}>
              <Txt s={12} w={800} ls={0.1} c={colors.ink2}>
                {t('result.productName')}
              </Txt>
              <Txt s={21} w={800} lh={1.2}>
                {p.product.name}
              </Txt>
              <Txt s={14} c={colors.ink2}>
                {p.product.variant}
              </Txt>
            </View>
          </Pressable>
          <View style={styles.earn}>
            <View style={styles.earnIcon}>
              <Icon name="star" size={30} color={colors.amberStar} />
            </View>
            <View style={styles.earnText}>
              <Txt s={12} w={800} ls={0.1} c={colors.amberText}>
                {t('result.youWillEarn')}
              </Txt>
              <Txt s={30} w={800} lh={1.1} c={colors.amberText}>
                {t('result.earnPoints', { points: groupIN(p.points) })}
              </Txt>
              <Txt s={14} c={colors.amberText}>
                {t('result.worth', { amount: inr(p.points) })}
              </Txt>
              {p.multiplier ? (
                <View style={styles.multiplier}>
                  <Icon name="zap" size={14} color={colors.white} strokeWidth={2.4} />
                  <Txt s={12} w={800} c={colors.white}>
                    {t('result.multiplier', { factor: p.multiplier.factor, label: p.multiplier.label })}
                  </Txt>
                </View>
              ) : null}
            </View>
          </View>
          <Rows>
            {p.product.mrp !== undefined ? (
              <Row icon="tag" label={t('result.purchaseValue')} value={inr(p.product.mrp)} />
            ) : null}
            <Row icon="scan" label={box ? ta('box.boxCode') : t('result.productCode')} value={p.code} last />
          </Rows>
          <View style={styles.info}>
            <Icon name="info" size={20} color={colors.ink2} />
            <Txt s={14} lh={1.5} c={colors.ink2} style={styles.flex}>
              {box ? ta('box.info') : t('result.info')}
            </Txt>
          </View>
        </>
      ) : q.isError && !(err instanceof ApiError && ['ALREADY_USED', 'NOT_ELIGIBLE', 'INVALID', 'WRONG_CODE_KIND'].includes(err.code)) ? (
        <ErrorCard error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <Skeleton height={46} radius={14} />
          <Skeleton height={126} radius={20} />
          <Skeleton height={124} radius={20} />
          <Skeleton height={110} radius={20} />
        </>
      )}
    </Screen>
  );
}

// ------------------------------------------------------------------ ClaimSubmitted

/**
 * "Points Added!" (BS §9.3 #19). A success screen: Back goes Home. `box`: the dealer's box scan
 * (ADR-0013 §1): his redeem button goes to his distributor, and Scan Another opens Scan Box.
 */
export function ClaimSubmitted({ route }: NativeStackScreenProps<AppParamList, 'ClaimSubmitted'>) {
  const { t } = useTranslation('redeem');
  const ta = useTranslation('approval').t;
  const { credited, productName, bonus, bonusTitle } = route.params;
  const box = Boolean(route.params.box);
  const [at] = useState(() => now());
  const wallet = useWallet();
  const redeemOn = useFeature(box ? 'redeem_dealer' : 'redeem_electrician');
  useBackGoesHome();
  const balance = wallet.data?.available;
  const canRedeem = !box && redeemOn && balance !== undefined && balance >= MIN_REDEEM_ELECTRICIAN;

  return (
    <ResultScreen
      footer={
        <>
          {redeemOn ? (
            box ? (
              <Button label={ta('box.redeem')} icon="send" onPress={() => goHome('DealerScan')} />
            ) : (
              <Button label={t('claimed.redeemNow')} icon="gift" onPress={() => goHome('Redeem')} />
            )
          ) : null}
          <Button
            label={box ? ta('box.scanAnother') : t('claimed.scanAnother')}
            icon="scan"
            variant={redeemOn ? 'secondary' : 'primary'}
            onPress={() => (box ? goHome('DealerBoxScan') : goHome('Scan'))}
          />
        </>
      }
    >
      <Hero tone="green" icon="check" title={t('claimed.title')}>
        <View style={styles.pill}>
          <Txt s={22} w={800} c={colors.greenText}>
            {t('claimed.pill', { points: groupIN(credited) })}
          </Txt>
        </View>
        <Txt s={16} lh={1.5} c={colors.ink2} align="center" style={styles.heroBody}>
          {box ? ta('box.claimedBody', { product: productName }) : t('claimed.body', { product: productName })}
        </Txt>
      </Hero>
      {bonus ? (
        <View style={styles.bonus}>
          <Icon name="award" size={22} color={colors.greenText} />
          <Txt s={15} w={700} c={colors.greenText} style={styles.flex}>
            {t('claimed.bonus', { points: groupIN(bonus), title: bonusTitle ?? '' })}
          </Txt>
        </View>
      ) : null}
      {balance === undefined ? (
        wallet.isError ? (
          <ErrorCard error={wallet.error} onRetry={() => void wallet.refetch()} />
        ) : (
          <Skeleton height={140} radius={22} />
        )
      ) : (
        <View style={styles.balance}>
          <Txt s={13} w={800} ls={0.1} c={colors.ink2}>
            {t('claimed.newBalance')}
          </Txt>
          <Txt s={48} w={800} lh={1.05} ls={-0.02}>
            {groupIN(balance)}
          </Txt>
          <WorthLine points={balance} />
        </View>
      )}
      <Rows>
        <Row icon="tag" label={t('claimed.product')} value={productName} />
        <Row icon="clock" label={t('claimed.date')} value={dayMonthTime(at)} last />
      </Rows>
      {canRedeem ? (
        <View style={styles.nudge}>
          <Icon name="gift" size={22} color={colors.amberStar} />
          <Txt s={15} w={700} c={colors.amberText} style={styles.flex}>
            {t('claimed.nudge', { amount: inr(roundHundredBelow(balance)) })}
          </Txt>
        </View>
      ) : null}
    </ResultScreen>
  );
}

// ------------------------------------------------------------------ ScanError

/** "QR code already used" / not eligible / invalid (BS §9.3 #20). */
export function ScanError({ route }: NativeStackScreenProps<AppParamList, 'ScanError'>) {
  const { t } = useTranslation('redeem');
  const ta = useTranslation('approval').t;
  const tc = useTranslation('common').t;
  const { reason, usedAt, byYou } = route.params;
  // ADR-0013 §1: the dealer's box scanner uses this screen too, with box wording.
  const box = Boolean(route.params.box);

  let title: string;
  let body: string;
  if (reason === 'ALREADY_USED') {
    title = t('scanError.usedTitle');
    const date = usedAt ? dayMonth(new Date(usedAt)) : '';
    if (box) body = ta(byYou ? 'box.usedBodyByYou' : 'box.usedBody', { date });
    else body = t(byYou ? 'scanError.usedBodyByYou' : 'scanError.usedBody', { date });
  } else if (reason === 'NOT_ELIGIBLE') {
    title = box ? ta('box.notEligibleTitle') : t('scanError.notEligibleTitle');
    body = box ? ta('box.notEligibleBody') : t('scanError.notEligibleBody');
  } else {
    title = t('scanError.invalidTitle');
    body = box ? ta('box.invalidBody') : t('scanError.invalidBody');
  }
  // "Other reasons": the ones that aren't this screen's reason.
  const reasons = [
    reason !== 'NOT_ELIGIBLE' ? t('scanError.reasonNotEligible') : null,
    reason !== 'ALREADY_USED' ? t('scanError.reasonUsed') : null,
    t('scanError.reasonDamaged'),
  ].filter((x): x is string => Boolean(x));

  return (
    <ResultScreen
      footer={
        <>
          <Button
            label={t('scanError.scanAgain')}
            icon="scan"
            onPress={() => (box ? popTo('DealerBoxScan') : popTo('Scan'))}
          />
          <Button label={tc('actions.backToHome')} variant="secondary" onPress={() => goHome()} />
        </>
      }
    >
      <Hero tone="red" icon="close" title={title} subtitle={body} />
      <View style={[styles.card, styles.reasons]}>
        <Txt s={16} w={800}>
          {t('scanError.otherReasons')}
        </Txt>
        {reasons.map((r) => (
          <View key={r} style={styles.reason}>
            <Icon name="alert" size={20} color={colors.ink2} />
            <Txt s={15} lh={1.45} c="#3F3B37" style={styles.flex}>
              {r}
            </Txt>
          </View>
        ))}
      </View>
      <Pressable
        onPress={() => toTab('Help')}
        accessibilityRole="button"
        style={({ pressed }) => [styles.help, pressed && styles.pressed]}
      >
        <Icon name="help" size={24} color={colors.ink} />
        <Txt s={16} w={700} style={styles.flex}>
          {t('scanError.getHelp')}
        </Txt>
        <Icon name="chevronRight" size={20} color={colors.ink2} />
      </Pressable>
    </ResultScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingTop: 8, gap: 14 },
  card: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 20,
    padding: 18,
  },
  pressed: { opacity: 0.9 },
  product: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  well: {
    width: 88,
    height: 88,
    borderRadius: 16,
    backgroundColor: colors.mute,
    alignItems: 'center',
    justifyContent: 'center',
  },
  productText: { flex: 1, gap: 6 },
  earn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 18,
    borderRadius: 20,
    backgroundColor: colors.amberTint,
    borderWidth: 1,
    borderColor: colors.amberBorder,
  },
  earnIcon: {
    width: 54,
    height: 54,
    borderRadius: 16,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  earnText: { flex: 1, gap: 2 },
  multiplier: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    marginTop: 6,
    height: 26,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: colors.red,
  },
  info: { flexDirection: 'row', gap: 10 },
  pill: {
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 999,
    backgroundColor: colors.greenTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroBody: { maxWidth: 300 },
  bonus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 16,
    backgroundColor: colors.greenTint,
  },
  balance: {
    borderRadius: 22,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 20,
    alignItems: 'center',
    gap: 4,
  },
  nudge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 16,
    backgroundColor: colors.amberTint,
  },
  reasons: { gap: 12 },
  reason: { flexDirection: 'row', gap: 10 },
  help: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 18,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
});
