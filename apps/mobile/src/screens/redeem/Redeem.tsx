import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { api, ApiError, type PartnerSummary } from '@/api';
import { go, replace } from '@/app/navigation/nav';
import type { AppParamList } from '@/app/navigation/routes';
import { toTab } from '@/components/domain/redeem/nav';
import {
  amountError,
  ManualIdSheet,
  Notice,
  NoteLine,
  PartnerCard,
  PartnerCardSkeleton,
  useRedemptionErrorText,
} from '@/components/domain/redeem/Partner';
import { Scanner } from '@/components/domain/redeem/Scanner';
import { NumberedSteps } from '@/components/domain/redeem/Steps';
import { TopBar } from '@/components/layout/Bars';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { AmountPicker, BigAmountCard, Button, ErrorCard, InfoBox, Row, Rows, SectionHeader, Skeleton, Txt } from '@/components/ui';
import { MIN_REDEEM_ELECTRICIAN, QUICK_AMOUNTS } from '@/config/app';
import { GuestLockedScreen, PausedScreen } from '@/components/domain/approval';
import {
  useActiveRedemption,
  useApiMutation,
  useFeature,
  useIsGuest,
  usePartner,
  useResolvePartner,
  useWallet,
} from '@/hooks/api';
import { feedback } from '@/services/feedback';
import { toast } from '@/store/ui';
import { colors } from '@/theme';
import { groupIN, inr } from '@/utils/format';

// ------------------------------------------------------------------ Redeem

/**
 * Electrician redemption entry points: a guest (ADR-0013 §3) sees the "Awaiting dealer approval"
 * card; with redeem_electrician off (ADR-0012 §4) the screen says redeeming is paused.
 */
function useRedeemGate(title: string) {
  const ta = useTranslation('approval').t;
  const guest = useIsGuest();
  const on = useFeature('redeem_electrician');
  if (guest) return <GuestLockedScreen title={title} message={ta('guest.lockedRedeem')} />;
  if (!on) return <PausedScreen title={title} message={ta('paused.redeeming')} />;
  return null;
}

/** "Redeem Points" (BS §9.3 #22): choose an amount, then scan the dealer's QR. */
export function Redeem(props: NativeStackScreenProps<AppParamList, 'Redeem'>) {
  const { t } = useTranslation('redeem');
  return useRedeemGate(t('redeem.title')) ?? <RedeemAmount {...props} />;
}

function RedeemAmount(_: NativeStackScreenProps<AppParamList, 'Redeem'>) {
  const { t } = useTranslation('redeem');
  const wallet = useWallet();
  const active = useActiveRedemption();
  const available = wallet.data?.available;
  // Default 500, or everything if that's less (BS §9.3 #22) — until the user edits it.
  const [edited, setValue] = useState<string | null>(null);
  const value = edited ?? (available === undefined ? '' : String(Math.min(500, available)));

  const held = active.data?.state === 'HELD' || active.data?.state === 'CASH_GIVEN' ? active.data : null;
  const min = MIN_REDEEM_ELECTRICIAN;
  const error =
    available === undefined
      ? null
      : amountError(value, { min, available }, {
          empty: t('redeem.errEmpty'),
          min: (m) => t('redeem.errMin', { min: groupIN(m) }),
          max: (a) => t('redeem.errMax', { available: a }),
        });
  const points = Number(value || '0');

  return (
    <Screen
      header={<TopBar title={t('redeem.title')} />}
      contentStyle={styles.content}
      footer={
        <ActionBar>
          <Button
            label={t('redeem.scanDealer')}
            icon="scan"
            disabled={available === undefined || Boolean(error) || Boolean(held) || active.isPending}
            onPress={() => go('RedeemScan', { points })}
          />
        </ActionBar>
      }
    >
      {available === undefined ? (
        wallet.isError ? (
          <ErrorCard error={wallet.error} onRetry={() => void wallet.refetch()} />
        ) : (
          <>
            <Skeleton height={130} radius={22} />
            <Skeleton height={140} radius={14} />
          </>
        )
      ) : (
        <>
          <View style={styles.available}>
            <Txt s={13} w={800} ls={0.1} c={colors.ink2}>
              {t('redeem.available')}
            </Txt>
            <Txt s={40} w={800} lh={1.05}>
              {groupIN(available)}{' '}
              <Txt s={18} w={800} c={colors.ink2}>
                {t('redeem.points')}
              </Txt>
            </Txt>
            <Txt s={14} w={700} c={colors.green}>
              {t('redeem.worth', { amount: inr(available) })}
            </Txt>
          </View>
          {held ? (
            <Notice
              tone="amber"
              title={t('redeem.activeTitle')}
              body={t('redeem.activeBody', { amount: inr(held.points), name: held.receiver.name })}
              link={t('redeem.activeLink')}
              onLink={() => go('RedeemWaiting', { id: held.id })}
            />
          ) : (
            <>
              <AmountPicker
                label={t('redeem.label')}
                value={value}
                onChange={setValue}
                quick={QUICK_AMOUNTS.ELECTRICIAN}
                max={available}
                error={error}
              />
              <NoteLine
                icon="info"
                color={colors.ink2}
                text={t('redeem.note', { min: groupIN(min) })}
                style={styles.tight}
              />
            </>
          )}
        </>
      )}
      <SectionHeader title={t('redeem.howItWorks')} />
      <NumberedSteps
        highlight={1}
        steps={[
          { title: t('redeem.step1'), subtitle: t('redeem.step1Sub', { min: groupIN(min) }) },
          { title: t('redeem.step2'), subtitle: t('redeem.step2Sub') },
          { title: t('redeem.step3'), subtitle: t('redeem.step3Sub') },
        ]}
      />
    </Screen>
  );
}

// ------------------------------------------------------------------ RedeemScan

/**
 * Scan the dealer's QR (BS §9.3 #23). OK → RedeemConfirm; PAUSED → RedeemPaused; INVALID (a
 * product or distributor QR too) → toast and keep scanning. "Enter Dealer Code" opens a sheet.
 */
export function RedeemScan(props: NativeStackScreenProps<AppParamList, 'RedeemScan'>) {
  const { t } = useTranslation('redeem');
  return useRedeemGate(t('partnerScan.dealerTitle')) ?? <RedeemScanner {...props} />;
}

function RedeemScanner({ route }: NativeStackScreenProps<AppParamList, 'RedeemScan'>) {
  const { t } = useTranslation('redeem');
  const tc = useTranslation('common').t;
  const { points } = route.params;
  const resolve = useResolvePartner();
  const [sheet, setSheet] = useState(false);

  /** Returns an error message for the manual sheet; scans show it as a toast. */
  const lookup = async (payload: string, manual: boolean): Promise<string | null> => {
    try {
      const p = await resolve.mutateAsync({ payload, expect: 'DEALER' });
      setSheet(false);
      go('RedeemConfirm', { points, partnerId: p.publicId });
      return null;
    } catch (e) {
      if (e instanceof ApiError && e.code === 'PAUSED') {
        const p = e.meta?.partner as PartnerSummary | undefined;
        setSheet(false);
        if (p) go('RedeemPaused', { partnerId: p.publicId, points });
        return null;
      }
      if (e instanceof ApiError && ['INVALID', 'NOT_FOUND', 'WRONG_ROLE', 'NOT_LINKED'].includes(e.code)) {
        return manual ? t('partnerScan.dealerCodeInvalid') : t('partnerScan.dealerInvalid');
      }
      if (e instanceof ApiError && e.code === 'FEATURE_OFF') return t('approval:paused.redeeming');
      // ADR-0014 §3: pending, paused or closed dealer; the server names him.
      if (e instanceof ApiError && e.code === 'NOT_ACTIVE' && e.meta?.partner) return e.message;
      return e instanceof ApiError && e.code === 'NETWORK' ? tc('errors.network') : tc('errors.generic');
    }
  };

  return (
    <Scanner
      title={t('partnerScan.dealerTitle')}
      variant="partner"
      pill={t('partnerScan.dealerPill', { points: groupIN(points), amount: inr(points) })}
      hint={t('partnerScan.dealerHint')}
      sheetText={t('partnerScan.dealerSheetText')}
      manualLabel={t('partnerScan.dealerManual')}
      onManual={() => setSheet(true)}
      simulate="DEALER"
      paused={sheet}
      onScan={async (payload) => {
        const err = await lookup(payload, false);
        if (err) toast(err);
      }}
    >
      <ManualIdSheet
        visible={sheet}
        onClose={() => setSheet(false)}
        title={t('partnerScan.dealerManual')}
        label={t('partnerScan.dealerInputLabel')}
        hint={t('partnerScan.dealerInputHint')}
        placeholder="DL-2231"
        onSubmit={(id) => lookup(id, true)}
      />
    </Scanner>
  );
}

// ------------------------------------------------------------------ RedeemConfirm

/** "Confirm Redemption" (BS §9.3 #24): Request ₹X Cash puts the points on hold. */
export function RedeemConfirm({ route }: NativeStackScreenProps<AppParamList, 'RedeemConfirm'>) {
  const { t } = useTranslation('redeem');
  const { points, partnerId } = route.params;
  const partner = usePartner(partnerId, 'DEALER');
  const wallet = useWallet();
  const errorText = useRedemptionErrorText();
  const create = useApiMutation((v: { partnerId: string; points: number }) => api.createRedemption(v), {
    onSuccess: (r) => {
      feedback.tick();
      replace('RedeemWaiting', { id: r.id });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'PAUSED') replace('RedeemPaused', { partnerId, points });
    },
  });
  const err = create.error;
  const activeId =
    err instanceof ApiError && err.code === 'ACTIVE_EXISTS' ? (err.meta?.redemptionId as string | undefined) : undefined;
  const p = partner.data;
  const amount = inr(points);

  return (
    <Screen
      header={<TopBar title={t('confirm.title')} />}
      contentStyle={styles.confirmContent}
      footer={
        <ActionBar>
          <Button
            label={t('confirm.request', { amount })}
            icon="send"
            disabled={!p}
            loading={create.isPending}
            onPress={() => create.mutate({ partnerId, points })}
          />
          <Button label={t('confirm.cancel')} variant="link" onPress={() => toTab('Rewards')} />
        </ActionBar>
      }
    >
      {p ? (
        <>
          <PartnerCard partner={p} verified={t('confirm.dealerVerified')} />
          <BigAmountCard
            eyebrow={t('confirm.youGetCash')}
            amount={amount}
            caption={t('confirm.heldFor', { points: groupIN(points), name: p.name })}
          />
          <Rows>
            <Row icon="star" label={t('confirm.pointsUsed')} value={t('common.pointsValue', { points: groupIN(points) })} />
            <Row
              icon="card"
              label={t('confirm.balanceAfter')}
              value={
                wallet.data
                  ? t('common.pointsValue', { points: groupIN(Math.max(0, wallet.data.available - points)) })
                  : '…'
              }
              last
            />
          </Rows>
          <InfoBox icon="shieldCheck">{t('confirm.holdInfo')}</InfoBox>
          {err && !(err instanceof ApiError && err.code === 'PAUSED') ? (
            <Notice
              tone="red"
              title={errorText(err, p)}
              link={activeId ? t('confirm.errActiveLink') : undefined}
              onLink={activeId ? () => go('RedeemWaiting', { id: activeId }) : undefined}
            />
          ) : null}
        </>
      ) : partner.isError ? (
        <ErrorCard error={partner.error} onRetry={() => void partner.refetch()} />
      ) : (
        <>
          <PartnerCardSkeleton verified />
          <Skeleton height={140} radius={22} />
          <Skeleton height={110} radius={20} />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { gap: 16, paddingBottom: 20 },
  confirmContent: { gap: 14, paddingBottom: 20 },
  available: {
    borderRadius: 22,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 18,
    alignItems: 'center',
    gap: 4,
  },
  tight: { marginTop: -6 },
});
