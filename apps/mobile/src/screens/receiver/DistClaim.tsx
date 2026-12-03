import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { api, ApiError, type LocalFile, type Wallet } from '@/api';
import { replace } from '@/app/navigation/nav';
import { InvoicePicker } from '@/components/domain/receiver';
import { Icon } from '@/components/icons';
import { TopBar } from '@/components/layout/Bars';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { AmountPicker, Button, InfoBox, QueryView, Skeleton, Txt } from '@/components/ui';
import { DEMO_MODE, QUICK_AMOUNTS } from '@/config/app';
import { refreshAppConfig, useApiMutation, useWallet } from '@/hooks/api';
import { toast } from '@/store/ui';
import { colors, radii } from '@/theme';
import { groupIN, inr } from '@/utils/format';

type ClaimVars = { points: number; invoice?: LocalFile };

/**
 * DistClaim ("Claim from Pantan", build spec §9.5 #49, §10.3). No minimum; points are reserved
 * on submit and leave only when the admin pays. The invoice is required, except in demo builds
 * (DEMO_MODE), where the requirement hint shows but doesn't block.
 */
export function DistClaim() {
  const { t } = useTranslation('receiver');
  const { t: tc } = useTranslation('common');
  const ta = useTranslation('approval').t;
  const wallet = useWallet();
  // null = untouched: defaults to "All" (the whole available balance) once the wallet loads.
  const [value, setValue] = useState<string | null>(null);
  const [invoice, setInvoice] = useState<LocalFile | null>(null);
  const [overAvailable, setOverAvailable] = useState<number | null>(null);

  const available = wallet.data?.available ?? 0;
  const amount = value ?? String(available);
  const points = Number(amount) || 0;
  const max = overAvailable ?? available;
  const tooMuch = points > max;
  const valid = points >= 1 && !tooMuch;
  const invoiceMissing = !invoice;

  const m = useApiMutation((v: ClaimVars) => api.createClaim(v), {
    onSuccess: (c) => replace('DistClaimDone', { id: c.id }),
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'INSUFFICIENT') {
        const a = typeof e.meta?.available === 'number' ? e.meta.available : available;
        setOverAvailable(a);
        void wallet.refetch();
      } else if (e instanceof ApiError && e.code === 'FEATURE_OFF') {
        // Claims were paused since the flags were read (ADR-0012 §4): say so, and re-read the
        // flags so the Rewards button shows it too.
        toast(ta('paused.claims'));
        void refreshAppConfig();
      } else {
        toast(tc(e instanceof ApiError && e.code === 'NETWORK' ? 'errors.network' : 'errors.generic'));
      }
    },
  });

  const submit = () => m.mutate({ points, invoice: invoice ?? undefined });

  return (
    <Screen
      header={<TopBar title={t('claim.title')} />}
      contentStyle={styles.content}
      footer={
        <ActionBar>
          <Button
            icon="send"
            label={t('claim.submit')}
            onPress={submit}
            loading={m.isPending}
            disabled={!wallet.data || !valid || (invoiceMissing && !DEMO_MODE)}
            haptic
          />
        </ActionBar>
      }
    >
      <QueryView q={wallet} skeleton={<ClaimSkeleton />}>
        {(w: Wallet) => (
          <>
            <View style={styles.available}>
              <Txt s={13} w={800} ls={0.1} c={colors.ink2} align="center">
                {t('claim.available')}
              </Txt>
              <Txt s={40} w={800} lh={1.05} align="center">
                {groupIN(w.available)}{' '}
                <Txt s={18} w={800} c={colors.ink2}>
                  {t('claim.points')}
                </Txt>
              </Txt>
              <Txt s={14} w={700} c={colors.green} align="center">
                {t('claim.worth', { amount: inr(w.available) })}
              </Txt>
            </View>
            <View style={styles.picker}>
              <AmountPicker
                label={t('claim.pointsToClaim')}
                value={amount}
                onChange={(v) => {
                  setValue(v);
                  setOverAvailable(null);
                }}
                quick={QUICK_AMOUNTS.DISTRIBUTOR}
                max={w.available}
                allLabel={t('claim.all')}
                error={tooMuch ? t('claim.errorMax', { points: groupIN(max) }) : null}
              />
              <View style={styles.noMin}>
                <Icon name="check" size={15} color={colors.greenText} strokeWidth={2.6} />
                <Txt s={13} w={700} c={colors.greenText}>
                  {t('claim.noMinimum')}
                </Txt>
              </View>
            </View>
            <InvoicePicker value={invoice} onChange={setInvoice} hint={t('claim.invoiceRequired')} />
            <InfoBox>{t('claim.info')}</InfoBox>
          </>
        )}
      </QueryView>
    </Screen>
  );
}

function ClaimSkeleton() {
  return (
    <>
      <Skeleton height={122} radius={radii.cardBig} />
      <Skeleton width={120} height={18} radius={6} />
      <Skeleton height={56} radius={radii.md} />
      <Skeleton width={230} height={40} radius={20} />
      <Skeleton height={56} radius={radii.lg} />
      <Skeleton height={114} radius={radii.lg} />
    </>
  );
}

const styles = StyleSheet.create({
  // DistClaim.html <main>: padding 16 20 20, gap 16.
  content: { paddingTop: 16, gap: 16 },
  // radius 22, padding 18, centred, gap 4.
  available: {
    borderRadius: radii.cardBig,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 18,
    alignItems: 'center',
    gap: 4,
  },
  // Chips and the "No minimum" line sit 10 below the field (gap 16, margin-top −6).
  picker: { gap: 10 },
  noMin: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
