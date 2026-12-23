import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';

import { api, ApiError, type PartnerSummary } from '@/api';
import { go, replace } from '@/app/navigation/nav';
import type { AppParamList } from '@/app/navigation/routes';
import {
  amountError,
  ManualIdSheet,
  MessageSheet,
  Notice,
  NoteLine,
  PartnerCard,
  PartnerCardSkeleton,
  useRedemptionErrorText,
} from '@/components/domain/redeem/Partner';
import { Scanner } from '@/components/domain/redeem/Scanner';
import { TopBar } from '@/components/layout/Bars';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { AmountPicker, Button, ErrorCard, InfoBox, Skeleton } from '@/components/ui';
import { QUICK_AMOUNTS } from '@/config/app';
import { GuestDealerGate, PausedScreen } from '@/components/domain/approval';
import {
  useActiveRedemption,
  useApiMutation,
  useFeature,
  useMe,
  usePartner,
  useResolvePartner,
  useWallet,
} from '@/hooks/api';
import { feedback } from '@/services/feedback';
import { toast } from '@/store/ui';
import { colors } from '@/theme';
import { groupIN, inr } from '@/utils/format';

type SheetState =
  | { kind: 'none' }
  | { kind: 'manual' }
  | { kind: 'notLinked'; linked: PartnerSummary }
  | { kind: 'paused'; partner: PartnerSummary };

// ------------------------------------------------------------------ DealerScan

/**
 * Scan Distributor's QR (BS §9.4 #32, centre tab). Only the dealer's linked distributor works:
 * NOT_LINKED and PAUSED open sheets, INVALID toasts and keeps scanning.
 */
export function DealerScan(props: NativeStackScreenProps<AppParamList, 'DealerScan'>) {
  const { t } = useTranslation('redeem');
  // ADR-0012 §4: redeem_dealer off pauses the dealer's redemptions.
  const on = useFeature('redeem_dealer');
  if (!on) return <PausedScreen title={t('partnerScan.distTitle')} message={t('approval:paused.redeeming')} />;
  return (
    <GuestDealerGate title={t('partnerScan.distTitle')} message={t('approval:guestDealer.lockedRedeem')}>
      <DistributorScanner {...props} />
    </GuestDealerGate>
  );
}

function DistributorScanner(_: NativeStackScreenProps<AppParamList, 'DealerScan'>) {
  const { t } = useTranslation('redeem');
  const tc = useTranslation('common').t;
  const wallet = useWallet();
  const me = useMe();
  const resolve = useResolvePartner();
  const [sheet, setSheet] = useState<SheetState>({ kind: 'none' });
  const close = () => setSheet({ kind: 'none' });

  const lookup = async (payload: string, manual: boolean): Promise<string | null> => {
    try {
      const p = await resolve.mutateAsync({ payload, expect: 'DISTRIBUTOR' });
      close();
      go('DealerSettle', { partnerId: p.publicId });
      return null;
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === 'NOT_LINKED' && e.meta?.linked) {
          setSheet({ kind: 'notLinked', linked: e.meta.linked as PartnerSummary });
          return null;
        }
        if (e.code === 'PAUSED' && e.meta?.partner) {
          setSheet({ kind: 'paused', partner: e.meta.partner as PartnerSummary });
          return null;
        }
        if (['INVALID', 'NOT_FOUND', 'WRONG_ROLE'].includes(e.code)) {
          return manual ? t('partnerScan.distCodeInvalid') : t('partnerScan.distInvalid');
        }
        if (e.code === 'NETWORK') return tc('errors.network');
        // ADR-0014 §3: pending, paused or closed partner; the server names him.
        if (e.code === 'NOT_ACTIVE') return e.message;
        if (e.code === 'FEATURE_OFF') return t('approval:paused.redeeming');
      }
      return tc('errors.generic');
    }
  };

  const available = wallet.data?.available;
  const linked = me.data?.linkedDistributor?.name;

  return (
    <Scanner
      title={t('partnerScan.distTitle')}
      variant="partner"
      pill={
        available === undefined
          ? undefined
          : t('partnerScan.distPill', { points: groupIN(available), amount: inr(available) })
      }
      hint={linked ? t('partnerScan.distHint', { name: linked }) : t('partnerScan.distHintGeneric')}
      sheetText={t('partnerScan.distSheetText')}
      manualLabel={t('partnerScan.distManual')}
      onManual={() => setSheet({ kind: 'manual' })}
      simulate="DISTRIBUTOR"
      paused={sheet.kind !== 'none'}
      onScan={async (payload) => {
        const err = await lookup(payload, false);
        if (err) toast(err);
      }}
    >
      <ManualIdSheet
        visible={sheet.kind === 'manual'}
        onClose={close}
        title={t('partnerScan.distManual')}
        label={t('partnerScan.distInputLabel')}
        hint={t('partnerScan.distInputHint')}
        placeholder="DS-0417"
        onSubmit={(id) => lookup(id, true)}
      />
      <MessageSheet
        visible={sheet.kind === 'notLinked'}
        onClose={close}
        icon="alert"
        title={t('partnerScan.notLinkedTitle')}
        body={
          sheet.kind === 'notLinked'
            ? t('partnerScan.notLinkedBody', { name: sheet.linked.name, id: sheet.linked.publicId })
            : ''
        }
        action={t('partnerScan.tryAgain')}
      />
      <MessageSheet
        visible={sheet.kind === 'paused'}
        onClose={close}
        icon="pause"
        title={t('partnerScan.pausedTitle')}
        body={sheet.kind === 'paused' ? t('partnerScan.pausedBody', { name: sheet.partner.name }) : ''}
        action={t('partnerScan.ok')}
      />
    </Scanner>
  );
}

// ------------------------------------------------------------------ DealerSettle

/** "Redeem with Distributor" (BS §9.4 #33): no minimum, default All, Request ₹X Cash. */
export function DealerSettle(props: NativeStackScreenProps<AppParamList, 'DealerSettle'>) {
  const { t } = useTranslation('redeem');
  return (
    <GuestDealerGate title={t('partnerScan.distTitle')} message={t('approval:guestDealer.lockedRedeem')}>
      <DealerSettleView {...props} />
    </GuestDealerGate>
  );
}

function DealerSettleView({ route }: NativeStackScreenProps<AppParamList, 'DealerSettle'>) {
  const { t } = useTranslation('redeem');
  const { partnerId } = route.params;
  const partner = usePartner(partnerId, 'DISTRIBUTOR');
  const wallet = useWallet();
  const active = useActiveRedemption();
  const errorText = useRedemptionErrorText();
  const available = wallet.data?.available;
  // Default All (BS §9.4 #33) until the user edits it.
  const [edited, setValue] = useState<string | null>(null);
  const value = edited ?? (available === undefined ? '' : String(available));

  const create = useApiMutation((v: { partnerId: string; points: number }) => api.createRedemption(v), {
    onSuccess: (r) => {
      feedback.tick();
      replace('DealerSettleWaiting', { id: r.id });
    },
  });
  const held = active.data?.state === 'HELD' || active.data?.state === 'CASH_GIVEN' ? active.data : null;
  const err = create.error;
  const activeId =
    held?.id ??
    (err instanceof ApiError && err.code === 'ACTIVE_EXISTS' ? (err.meta?.redemptionId as string | undefined) : undefined);
  const inputError =
    available === undefined
      ? null
      : amountError(value, { min: 1, available }, {
          empty: t('settle.errEmpty'),
          min: () => t('settle.errEmpty'),
          max: (a) => t('settle.errMax', { available: a }),
        });
  const points = Number(value || '0');
  const p = partner.data;

  return (
    <Screen
      header={<TopBar title={t('settle.title')} />}
      contentStyle={styles.content}
      footer={
        <ActionBar>
          <Button
            label={t('confirm.request', { amount: inr(points) })}
            icon="send"
            disabled={!p || available === undefined || Boolean(inputError) || Boolean(held)}
            loading={create.isPending}
            onPress={() => create.mutate({ partnerId, points })}
          />
        </ActionBar>
      }
    >
      {p ? (
        <PartnerCard partner={p} verified={t('settle.verified')} />
      ) : partner.isError ? (
        <ErrorCard error={partner.error} onRetry={() => void partner.refetch()} />
      ) : (
        <PartnerCardSkeleton verified />
      )}
      {held ? (
        <Notice
          tone="amber"
          title={t('redeem.activeTitle')}
          body={t('redeem.activeBody', { amount: inr(held.points), name: held.receiver.name })}
          link={t('redeem.activeLink')}
          onLink={() => go('DealerSettleWaiting', { id: held.id })}
        />
      ) : available === undefined ? (
        <Skeleton height={140} radius={14} />
      ) : (
        <>
          <AmountPicker
            label={t('settle.label')}
            value={value}
            onChange={setValue}
            quick={QUICK_AMOUNTS.DEALER}
            max={available}
            error={inputError}
          />
          <NoteLine
            icon="check"
            color={colors.greenText}
            text={t('settle.note', { points: groupIN(available) })}
            style={styles.tight}
          />
        </>
      )}
      <InfoBox icon="shieldCheck">{t('confirm.holdInfo')}</InfoBox>
      {err && !held ? (
        <Notice
          tone="red"
          title={errorText(err, p)}
          link={activeId ? t('confirm.errActiveLink') : undefined}
          onLink={activeId ? () => go('DealerSettleWaiting', { id: activeId }) : undefined}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { gap: 16, paddingBottom: 20 },
  tight: { marginTop: -6 },
});
