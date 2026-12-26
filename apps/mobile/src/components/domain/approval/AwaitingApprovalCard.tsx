import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { go } from '@/app/navigation/nav';
import { Icon } from '@/components/icons';
import { Button, ErrorCard, Skeleton, Txt } from '@/components/ui';
import { DEALER_REQUESTS_PER_DAY, ELECTRICIAN_REQUESTS_PER_DAY } from '@/config/app';
import { useMyDealerRequest, useMyDistributorRequest } from '@/hooks/api';
import { useSession } from '@/store/session';
import { toast } from '@/store/ui';
import { colors, shadows } from '@/theme';
import { dayMonthYear } from '@/utils/format';

/**
 * "Awaiting dealer approval" (ADR-0013 §3): what a guest electrician sees wherever points,
 * scanning, redeeming or rewards would be. Shows his dealer's shop, the request date and
 * "Change Dealer"; a rejected request shows the reason and asks him to choose another dealer.
 * No polling: "Check again" and pull-to-refresh re-read the request, and once it reads APPROVED
 * useMyDealerRequest refreshes the session, which unlocks the app.
 *
 * A guest dealer (ADR-0014 §2) sees the same card, waiting for Pantan (ADR-0025) and naming the
 * distributor he chose: guestDealer.* copy, "Change Distributor", and useMyDistributorRequest.
 */
export function AwaitingApprovalCard() {
  const { t: ta } = useTranslation('approval');
  const isDealer = useSession((s) => s.session?.role === 'DEALER');
  const eq = useMyDealerRequest();
  const dq = useMyDistributorRequest();
  const q = isDealer ? dq : eq;
  const [checking, setChecking] = useState(false);
  const p = isDealer ? 'guestDealer' : 'guest';
  const t = (key: string, o?: Record<string, unknown>) =>
    key.startsWith('guest.') ? ta(`${p}.${key.slice(6)}`, o) : ta(key, o);
  const limit = isDealer ? DEALER_REQUESTS_PER_DAY : ELECTRICIAN_REQUESTS_PER_DAY;
  const partnerOf = (d: typeof q.data) =>
    d ? ('distributor' in d ? d.distributor : d.dealer) : undefined;

  if (q.isPending) return <Skeleton height={250} radius={22} />;
  if (q.isError) return <ErrorCard error={q.error} onRetry={() => void q.refetch()} />;

  const r = q.data;
  const rejected = r?.status === 'REJECTED';
  const pending = r?.status === 'PENDING';
  const approved = r?.status === 'APPROVED';
  const left = r?.requestsLeftToday ?? limit;
  const canChange = left > 0;
  const dealer = r && r.status !== 'CANCELLED' ? partnerOf(r) : undefined;

  const check = async () => {
    setChecking(true);
    try {
      const res = await q.refetch();
      const d = res.data;
      if (d?.status === 'APPROVED') toast(t('guest.approved'));
      else if (d?.status === 'PENDING') toast(t('guest.stillWaiting', { dealer: partnerOf(d)?.name }));
    } finally {
      setChecking(false);
    }
  };

  const tone = rejected
    ? { bg: colors.errorTint, fg: colors.errorText, icon: 'close' as const }
    : { bg: colors.amberTint, fg: colors.amberText, icon: 'clock' as const };

  let body: string;
  if (approved) body = t('guest.approved');
  else if (rejected && dealer) body = t('guest.rejectedBody', { dealer: dealer.name });
  else if (dealer) body = t('guest.body', { dealer: dealer.name });
  else body = t('guest.bodyNoDealer');

  return (
    <View style={styles.card} accessibilityRole="summary">
      <View style={[styles.head, { backgroundColor: tone.bg }]}>
        <View style={styles.headIcon}>
          <Icon name={tone.icon} size={22} color={tone.fg} strokeWidth={2.4} />
        </View>
        <View style={styles.flex}>
          <Txt s={11.5} w={800} ls={0.1} c={tone.fg}>
            {t('guest.eyebrow')}
          </Txt>
          <Txt s={19} w={800} lh={1.25} c={tone.fg} accessibilityRole="header">
            {rejected ? t('guest.rejectedTitle') : t('guest.title')}
          </Txt>
        </View>
      </View>
      <View style={styles.body}>
        <Txt s={15} lh={1.5} c={colors.ink2}>
          {body}
        </Txt>
        {dealer ? (
          <View style={styles.dealer}>
            <View style={styles.dealerIcon}>
              <Icon name={isDealer ? 'truck' : 'store'} size={22} color={colors.ink} />
            </View>
            <View style={styles.flex}>
              <Txt s={16} w={800}>
                {dealer.name}
              </Txt>
              <Txt s={13} c={colors.ink2}>
                {[dealer.publicId, dealer.location].filter(Boolean).join(' · ')}
              </Txt>
            </View>
          </View>
        ) : null}
        {r && dealer ? (
          <View style={styles.line}>
            <Icon name="clock" size={16} color={colors.ink2} />
            <Txt s={13} w={600} c={colors.ink2}>
              {t('guest.requestedOn', { date: dayMonthYear(new Date(r.requestedAt)) })}
            </Txt>
          </View>
        ) : null}
        {rejected && r?.rejectReason ? (
          <View style={styles.reason}>
            <Txt s={14} lh={1.45} w={600} c={colors.errorText}>
              {t('guest.reason', { reason: r.rejectReason })}
            </Txt>
          </View>
        ) : null}
        {pending ? (
          <Txt s={13} lh={1.45} c={colors.ink2}>
            {t('guest.tip')}
          </Txt>
        ) : null}
        {!canChange && !approved ? (
          <Txt s={13} lh={1.45} w={600} c={colors.amberText}>
            {t('guest.noRequestsLeft', { limit })}
          </Txt>
        ) : null}
        {approved ? (
          // Approved, but the app hasn't unlocked yet (the session refresh failed): try again.
          <View style={styles.actions}>
            <Button label={t('guest.checkAgain')} variant="link" loading={checking} onPress={() => void check()} />
          </View>
        ) : (
          <View style={styles.actions}>
            <Button
              label={rejected ? t('guest.chooseDealer') : dealer ? t('guest.changeDealer') : t('guest.chooseFirst')}
              icon={isDealer ? 'truck' : 'store'}
              variant={pending ? 'secondary' : 'primary'}
              disabled={!canChange}
              onPress={() => go(isDealer ? 'ChangeDistributor' : 'ChangeDealer')}
            />
            {pending ? (
              <Button label={t('guest.checkAgain')} variant="link" loading={checking} onPress={() => void check()} />
            ) : null}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: {
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.pointsBorder,
    borderRadius: 22,
    overflow: 'hidden',
    ...shadows.tile,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16 },
  headIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { padding: 16, gap: 12 },
  dealer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.mute,
  },
  dealerIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  reason: { padding: 12, borderRadius: 12, backgroundColor: colors.errorTint },
  actions: { gap: 4, marginTop: 2 },
});
