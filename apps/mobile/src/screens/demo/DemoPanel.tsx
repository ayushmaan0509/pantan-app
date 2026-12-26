import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';

import { demo, type NextScanOverride, type Role } from '@/api';
import { go, goHome } from '@/app/navigation/nav';
import { Button, ConfirmSheet, Sheet, Toggle, Txt } from '@/components/ui';
import { queryClient } from '@/hooks/api';
import { useSession } from '@/store/session';
import { toast, useUi } from '@/store/ui';
import { colors, radii } from '@/theme';

/**
 * Presenter / Demo Panel (build spec §12). Opens from a 1.5 s long-press on the AppBar logo or
 * five taps on a Profile footer, only when EXPO_PUBLIC_DEMO_MODE=true (`demo` is null otherwise).
 * Lets one phone play every party: persona switch, the other side of a redemption, the admin,
 * the clock, scanner outcomes and network failures.
 */
export function DemoPanelHost() {
  const open = useUi((s) => s.demoOpen);
  const close = useUi((s) => s.closeDemo);
  if (!demo) return null;
  return <Sheet visible={open} onClose={close}>{open ? <DemoPanel /> : null}</Sheet>;
}

const PERSONAS: { role: Role; key: string }[] = [
  { role: 'ELECTRICIAN', key: 'personaElectrician' },
  { role: 'DEALER', key: 'personaDealer' },
  { role: 'DISTRIBUTOR', key: 'personaDistributor' },
];

const SCANS: { value: NextScanOverride; key: string }[] = [
  { value: null, key: 'scanValid' },
  { value: 'alreadyUsed', key: 'scanAlreadyUsed' },
  { value: 'notEligible', key: 'scanNotEligible' },
  { value: 'pausedDealer', key: 'scanPausedDealer' },
  { value: 'wrongDistributor', key: 'scanWrongDistributor' },
];

function DemoPanel() {
  const { t } = useTranslation('demo');
  const role = useSession((s) => s.session?.role);
  const close = useUi((s) => s.closeDemo);
  const [busy, setBusy] = useState<string | null>(null);
  const [nextScan, setNextScan] = useState<NextScanOverride>(demo?.getNextScan() ?? null);
  const [slow, setSlow] = useState(demo?.getSlowNetwork() ?? false);
  const [confirmReset, setConfirmReset] = useState(false);

  if (!demo) return null;
  const d = demo;

  /** Runs a demo action, shows its message, and refreshes every screen's data. */
  const run = async (id: string, action: () => Promise<string>) => {
    setBusy(id);
    try {
      const message = await action();
      await queryClient.invalidateQueries();
      toast(message);
    } catch (e) {
      toast(e instanceof Error ? e.message : t('failed'));
    } finally {
      setBusy(null);
    }
  };

  const switchTo = async (r: Role) => {
    setBusy(r);
    try {
      const session = await d.switchPersona(r);
      queryClient.clear();
      const sameRole = useSession.getState().session?.role === r;
      useSession.getState().signIn(session);
      close();
      if (sameRole) goHome();
    } catch (e) {
      toast(e instanceof Error ? e.message : t('failed'));
    } finally {
      setBusy(null);
    }
  };

  /** Log in as a seeded guest: Bikash (waiting for ABC Electricals) or Maa Tara (waiting for PQR). */
  const switchToGuest = async (who: 'electrician' | 'dealer' = 'electrician') => {
    setBusy(who === 'dealer' ? 'guestDealer' : 'guest');
    try {
      const session = who === 'dealer' ? await d.switchToGuestDealer() : await d.switchToGuestElectrician();
      queryClient.clear();
      const sameRole = useSession.getState().session?.role === session.role;
      useSession.getState().signIn(session);
      close();
      if (sameRole) goHome();
    } catch (e) {
      toast(e instanceof Error ? e.message : t('failed'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
      <View style={styles.titleRow}>
        <Txt s={20} w={800}>
          {t('title')}
        </Txt>
        <View style={styles.badge}>
          <Txt s={11} w={800} ls={0.1} c={colors.amberText}>
            {t('badge')}
          </Txt>
        </View>
      </View>

      <Group title={t('persona')}>
        <View style={styles.wrap}>
          {PERSONAS.map((p) => (
            <Chip
              key={p.role}
              label={t(p.key)}
              on={role === p.role}
              loading={busy === p.role}
              onPress={() => void switchTo(p.role)}
            />
          ))}
        </View>
      </Group>

      <Group title={t('otherParty')}>
        {/* ADR-0014 cash handshake: receiver side (I'm the shop) and redeemer side (I asked). */}
        <Action id="incoming" busy={busy} label={t('incomingRequest')} onPress={() => run('incoming', d.simulateIncomingRequest)} />
        <Action id="confirm" busy={busy} label={t('redeemerConfirms')} onPress={() => run('confirm', d.simulateRedeemerConfirms)} />
        <Action id="cancel" busy={busy} label={t('redeemerCancels')} onPress={() => run('cancel', d.simulateRedeemerCancels)} />
        <Action id="noCash" busy={busy} label={t('redeemerNoCash')} onPress={() => run('noCash', d.simulateRedeemerNoCash)} />
        <Action id="give" busy={busy} label={t('receiverGives')} onPress={() => run('give', () => d.simulateReceiverAnswers('GIVE_CASH'))} />
        <Action id="decline" busy={busy} label={t('receiverDeclines')} onPress={() => run('decline', () => d.simulateReceiverAnswers('DECLINE'))} />
        <Action id="resRecv" busy={busy} label={t('resolveReceiver')} onPress={() => run('resRecv', () => d.resolveDispute('RECEIVER'))} />
        <Action id="resRedm" busy={busy} label={t('resolveRedeemer')} onPress={() => run('resRedm', () => d.resolveDispute('REDEEMER'))} />
        {/* ADR-0023: Pantan writes in the dispute's messages. */}
        <Action id="disputeMsg" busy={busy} label={t('pantanDisputeMessage')} onPress={() => run('disputeMsg', d.pantanDisputeMessage)} />
        <Action id="approve" busy={busy} label={t('approveDistributor')} onPress={() => run('approve', d.approveDistributorApplication)} />
        <Action id="pay" busy={busy} label={t('payClaim')} onPress={() => run('pay', d.payLatestClaim)} />
        <Action id="reject" busy={busy} label={t('rejectClaim')} onPress={() => run('reject', d.rejectLatestClaim)} />
        {/* ADR-0022: Pantan answers a milestone gift request. */}
        <Action id="giftDeliver" busy={busy} label={t('deliverGift')} onPress={() => run('giftDeliver', d.deliverLatestGift)} />
        <Action id="giftReject" busy={busy} label={t('rejectGift')} onPress={() => run('giftReject', d.rejectLatestGift)} />
      </Group>

      {/* ADR-0013: a guest electrician waiting for his dealer, and the dealer's answer. */}
      <Group title={t('approval:demo.title')}>
        <Action id="guest" busy={busy} label={t('approval:demo.guest')} onPress={() => switchToGuest()} />
        <Action id="dApprove" busy={busy} label={t('approval:demo.approves')} onPress={() => run('dApprove', d.simulateDealerApproves)} />
        <Action id="dReject" busy={busy} label={t('approval:demo.rejects')} onPress={() => run('dReject', d.simulateDealerRejects)} />
        {/* ADR-0014 §2: a guest dealer, and Pantan's answer (ADR-0025). */}
        <Action id="guestDealer" busy={busy} label={t('approval:demo.guestDealer')} onPress={() => switchToGuest('dealer')} />
        <Action id="sApprove" busy={busy} label={t('approval:demo.pantanApproves')} onPress={() => run('sApprove', d.simulatePantanApprovesDealer)} />
        <Action id="sReject" busy={busy} label={t('approval:demo.pantanRejects')} onPress={() => run('sReject', d.simulatePantanRejectsDealer)} />
      </Group>

      {/* ADR-0014 §3: Pantan pauses or closes this account; the app signs out with the message. */}
      <Group title={t('accounts')}>
        <Action id="pause" busy={busy} label={t('pauseMe')} onPress={() => run('pause', () => d.setMyAccountStatus('PAUSE'))} />
        <Action id="close" busy={busy} label={t('closeMe')} onPress={() => run('close', () => d.setMyAccountStatus('TERMINATE'))} />
        <Action id="resume" busy={busy} label={t('resumeAll')} onPress={() => run('resume', d.resumeAllAccounts)} />
      </Group>

      <Group title={t('time')}>
        <View style={styles.wrap}>
          <Chip label={t('plus1h')} loading={busy === '1h'} onPress={() => void run('1h', () => d.advanceClock(1))} />
          <Chip label={t('plus24h')} loading={busy === '24h'} onPress={() => void run('24h', () => d.advanceClock(24))} />
          <Chip label={t('resetClock')} loading={busy === 'clock'} onPress={() => void run('clock', d.resetClock)} />
        </View>
      </Group>

      <Group title={t('scanner')}>
        <Txt s={13} c={colors.ink2}>
          {t('nextScan')}
        </Txt>
        <View style={styles.wrap}>
          {SCANS.map((s) => (
            <Chip
              key={s.key}
              label={t(s.key)}
              on={nextScan === s.value}
              onPress={() => {
                d.setNextScan(s.value);
                setNextScan(s.value);
              }}
            />
          ))}
        </View>
        <Button
          label={t('showQrCodes')}
          variant="secondary"
          icon="scan"
          onPress={() => {
            close();
            go('DemoQrCodes');
          }}
        />
      </Group>

      <Group title={t('network')}>
        <View style={styles.switchRow}>
          <Txt s={15} w={700} style={styles.flex}>
            {t('slowNetwork')}
          </Txt>
          <Toggle
            value={slow}
            label={t('slowNetwork')}
            onChange={(v) => {
              d.setSlowNetwork(v);
              setSlow(v);
            }}
          />
        </View>
        <Action
          id="fail"
          busy={busy}
          label={t('failNext')}
          onPress={async () => {
            d.failNextRequest();
            toast(t('failNextArmed'));
          }}
        />
      </Group>

      <Group title={t('data')}>
        <Action
          id="export"
          busy={busy}
          label={t('exportDb')}
          onPress={async () => {
            const json = await d.exportDb();
            await Share.share({ message: json, title: 'pantan-mockdb.json' });
          }}
        />
        <Action id="reset" busy={busy} danger label={t('resetAll')} onPress={async () => setConfirmReset(true)} />
      </Group>

      <ConfirmSheet
        visible={confirmReset}
        onClose={() => setConfirmReset(false)}
        title={t('resetConfirmTitle')}
        subtitle={t('resetConfirmBody')}
        confirmLabel={t('resetConfirm')}
        cancelLabel={t('keepData')}
        destructive
        loading={busy === 'resetAll'}
        onConfirm={async () => {
          setBusy('resetAll');
          try {
            const message = await d.resetAll();
            queryClient.clear();
            setConfirmReset(false);
            close();
            useSession.getState().signOut();
            toast(message);
          } finally {
            setBusy(null);
          }
        }}
      />
    </ScrollView>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.group}>
      <Txt s={12} w={800} ls={0.1} c={colors.ink2} upper>
        {title}
      </Txt>
      {children}
    </View>
  );
}

function Chip({ label, on, loading, onPress }: { label: string; on?: boolean; loading?: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={loading}
      accessibilityRole="button"
      accessibilityState={{ selected: Boolean(on), busy: Boolean(loading) }}
      style={[styles.chip, on && styles.chipOn, loading && styles.busy]}
    >
      <Txt s={14} w={700} c={on ? colors.white : colors.ink}>
        {label}
      </Txt>
    </Pressable>
  );
}

function Action({
  id,
  busy,
  label,
  onPress,
  danger,
}: {
  id: string;
  busy: string | null;
  label: string;
  onPress: () => Promise<unknown> | void;
  danger?: boolean;
}) {
  return (
    <Pressable
      onPress={() => void onPress()}
      disabled={busy !== null}
      accessibilityRole="button"
      style={({ pressed }) => [styles.action, pressed && styles.busy, busy === id && styles.busy]}
    >
      <Txt s={15} w={700} c={danger ? colors.redDark : colors.ink}>
        {busy === id ? '…' : label}
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scroll: { maxHeight: 620 },
  body: { gap: 18, paddingBottom: 8 },
  flex: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: colors.amberTint,
    borderWidth: 1,
    borderColor: colors.amberBorder,
  },
  group: { gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: colors.fieldBorder,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  busy: { opacity: 0.5 },
  action: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: radii.md,
    backgroundColor: colors.mute,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48 },
});
