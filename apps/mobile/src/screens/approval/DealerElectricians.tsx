import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { ApiError, type DealerJoinRequest, type ElectricianRequest } from '@/api';
import type { AppParamList } from '@/app/navigation/routes';
import { Icon } from '@/components/icons';
import { GuestDealerGate } from '@/components/domain/approval';
import { TopBar } from '@/components/layout/Bars';
import { Screen } from '@/components/layout/Screen';
import {
  Button,
  ConfirmSheet,
  EmptyState,
  ErrorCard,
  Field,
  SegmentedControl,
  Sheet,
  SkeletonList,
  StatusChip,
  Txt,
} from '@/components/ui';
import {
  useApproveDealer,
  useApproveElectrician,
  useDealerRequests,
  useElectricianRequests,
  useRejectDealer,
  useRejectElectrician,
} from '@/hooks/api';
import { toast } from '@/store/ui';
import { colors } from '@/theme';
import { dayMonthYear, formatMobile, initials } from '@/utils/format';

type Tab = 'PENDING' | 'DECIDED';

/** Who is asking to join: electricians (to a dealer) or dealers (to a distributor). */
type Kind = 'electrician' | 'dealer';

/** One request, whichever kind. `shop` is the dealer's shop name. */
interface JoinRequest {
  requestId: string;
  status: ElectricianRequest['status'];
  person: { publicId: string; name: string; shop?: string; mobile: string; city: string; state: string; pincode: string };
  requestedAt: string;
  decidedAt?: string;
  rejectReason?: string;
}

const fromElectrician = (r: ElectricianRequest): JoinRequest => ({ ...r, person: r.electrician });
const fromDealer = (r: DealerJoinRequest): JoinRequest => ({
  ...r,
  person: { ...r.dealer, shop: r.dealer.shopName !== r.dealer.name ? r.dealer.shopName : undefined },
});

/** reject_electrician's reason limit (CONTRACT-0012-0013). */
const REASON_MAX = 300;

/**
 * "New Electricians" (ADR-0013 §2): electricians who chose this dealer at sign-up (or by Change
 * Dealer). Approve makes the electrician active at once; Reject (with an optional reason he
 * will see) lets him choose another dealer. Both ask first. "Decided" lists the newest 50.
 * The backend's "New Electrician" notification links here.
 */
export function DealerElectricians(_: NativeStackScreenProps<AppParamList, 'DealerElectricians'>) {
  const { t } = useTranslation('approval');
  return (
    <GuestDealerGate title={t('requests.title')} message={t('guestDealer.lockedElectricians')}>
      <JoinRequests kind="electrician" />
    </GuestDealerGate>
  );
}

/**
 * "New Dealers" (ADR-0014 §2): the same screen for a distributor. Dealers who chose him at
 * sign-up (or by Change Distributor) wait here; Approve makes the dealer active at once.
 */
export function DistDealers(_: NativeStackScreenProps<AppParamList, 'DistDealers'>) {
  return <JoinRequests kind="dealer" />;
}

function JoinRequests({ kind }: { kind: Kind }) {
  const { t: ta } = useTranslation('approval');
  const tc = useTranslation('common').t;
  // Same copy shape, different words: requests.* (electricians) or dealerRequests.* (dealers).
  const ns = kind === 'electrician' ? 'requests' : 'dealerRequests';
  const t = (key: string, o?: Record<string, unknown>) =>
    key.startsWith('requests.') ? ta(`${ns}.${key.slice(9)}`, o) : ta(key, o);
  const [tab, setTab] = useState<Tab>('PENDING');
  const eq = useElectricianRequests(tab, { enabled: kind === 'electrician' });
  const dq = useDealerRequests(tab, { enabled: kind === 'dealer' });
  const q = kind === 'electrician' ? eq : dq;
  const [refreshing, setRefreshing] = useState(false);
  const [approveFor, setApproveFor] = useState<JoinRequest | null>(null);
  const [rejectFor, setRejectFor] = useState<JoinRequest | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);

  const closeAll = () => {
    setApproveFor(null);
    setRejectFor(null);
  };

  const onError = (e: unknown) => {
    if (e instanceof ApiError) {
      if (e.code === 'VALIDATION' && e.meta?.field === 'reason') {
        setReasonError(t('requests.reasonTooLong', { max: REASON_MAX }));
        return;
      }
      if (e.code === 'INVALID_STATE' || e.code === 'NOT_FOUND') {
        closeAll();
        toast(t('requests.alreadyHandled'));
        void q.refetch();
        return;
      }
      if (e.code === 'NETWORK') return toast(tc('errors.network'));
      if (e.code === 'RATE_LIMITED') return toast(t('errors.rateLimited'));
      if (e.code === 'FEATURE_OFF') return toast(t('paused.body'));
      return toast(e.message || tc('errors.generic'));
    }
    toast(tc('errors.generic'));
  };

  const approved = (name: string) => {
    setApproveFor(null);
    toast(t('requests.approved', { name }));
  };
  const rejected = (name: string) => {
    setRejectFor(null);
    toast(t('requests.rejected', { name }));
  };
  const approveE = useApproveElectrician({ onSuccess: (r) => approved(r.electrician.name), onError });
  const rejectE = useRejectElectrician({ onSuccess: (r) => rejected(r.electrician.name), onError });
  const approveD = useApproveDealer({ onSuccess: (r) => approved(r.dealer.name), onError });
  const rejectD = useRejectDealer({ onSuccess: (r) => rejected(r.dealer.name), onError });
  const approve = kind === 'electrician' ? approveE : approveD;
  const reject = kind === 'electrician' ? rejectE : rejectD;

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await q.refetch();
    } finally {
      setRefreshing(false);
    }
  };

  const openReject = (r: JoinRequest) => {
    setReason('');
    setReasonError(null);
    setRejectFor(r);
  };

  const submitReject = () => {
    if (!rejectFor) return;
    const text = reason.trim();
    if (text.length > REASON_MAX) {
      setReasonError(t('requests.reasonTooLong', { max: REASON_MAX }));
      return;
    }
    reject.mutate({ requestId: rejectFor.requestId, reason: text || undefined });
  };

  const list: JoinRequest[] =
    kind === 'electrician' ? (eq.data ?? []).map(fromElectrician) : (dq.data ?? []).map(fromDealer);
  const busy = approve.isPending || reject.isPending;

  return (
    <Screen
      header={<TopBar title={t('requests.title')} />}
      contentStyle={styles.content}
      refreshing={refreshing}
      onRefresh={() => void onRefresh()}
    >
      <SegmentedControl
        accessibilityLabel={t('requests.tabs')}
        value={tab}
        onChange={setTab}
        options={[
          { value: 'PENDING', label: t('requests.tabWaiting') },
          { value: 'DECIDED', label: t('requests.tabDecided') },
        ]}
      />
      {tab === 'PENDING' ? (
        <Txt s={14} lh={1.5} c={colors.ink2}>
          {t('requests.intro')}
        </Txt>
      ) : null}
      {q.isPending ? (
        <SkeletonList count={3} height={170} />
      ) : q.isError ? (
        <ErrorCard error={q.error} onRetry={() => void q.refetch()} />
      ) : list.length === 0 ? (
        tab === 'PENDING' ? (
          <EmptyState icon="users" title={t('requests.emptyTitle')} body={t('requests.emptyBody')} />
        ) : (
          <EmptyState icon="history" title={t('requests.emptyDecidedTitle')} body={t('requests.emptyDecidedBody')} />
        )
      ) : (
        list.map((r) => (
          <RequestCard
            key={r.requestId}
            request={r}
            t={t}
            disabled={busy}
            onApprove={() => setApproveFor(r)}
            onReject={() => openReject(r)}
          />
        ))
      )}

      <ConfirmSheet
        visible={approveFor !== null}
        onClose={() => setApproveFor(null)}
        title={approveFor ? t('requests.approveTitle', { name: approveFor.person.name }) : ''}
        subtitle={
          approveFor
            ? t('requests.approveBody', { name: approveFor.person.name, id: approveFor.person.publicId })
            : undefined
        }
        confirmLabel={t('requests.approveYes')}
        cancelLabel={t('requests.notNow')}
        loading={approve.isPending}
        onConfirm={() => approveFor && approve.mutate(approveFor.requestId)}
      />

      <Sheet
        visible={rejectFor !== null}
        onClose={() => setRejectFor(null)}
        title={rejectFor ? t('requests.rejectTitle', { name: rejectFor.person.name }) : undefined}
        subtitle={rejectFor ? t('requests.rejectBody', { name: rejectFor.person.name }) : undefined}
      >
        <Field
          label={t('requests.reasonLabel')}
          icon="chat"
          value={reason}
          onChangeText={(v) => {
            setReason(v);
            setReasonError(null);
          }}
          placeholder={t('requests.reasonPlaceholder')}
          maxLength={REASON_MAX}
          returnKeyType="done"
          hint={rejectFor ? t('requests.reasonHint', { name: rejectFor.person.name }) : undefined}
          error={reasonError}
        />
        <View style={styles.sheetActions}>
          <Button label={t('requests.rejectYes')} variant="dark" loading={reject.isPending} onPress={submitReject} />
          <Button label={t('requests.notNow')} variant="secondary" onPress={() => setRejectFor(null)} />
        </View>
      </Sheet>
    </Screen>
  );
}

function RequestCard({
  request: r,
  t,
  disabled,
  onApprove,
  onReject,
}: {
  request: JoinRequest;
  t: (key: string, o?: Record<string, unknown>) => string;
  disabled: boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  const e = r.person;
  const place = [e.city, e.state].filter(Boolean).join(', ') + (e.pincode ? ` ${e.pincode}` : '');
  const pending = r.status === 'PENDING';
  const decided = r.decidedAt ? dayMonthYear(new Date(r.decidedAt)) : '';
  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <View style={styles.avatar}>
          <Txt s={18} w={800} c={colors.red}>
            {initials(e.name)}
          </Txt>
        </View>
        <View style={styles.flex}>
          <Txt s={17} w={800}>
            {e.name}
          </Txt>
          {e.shop ? (
            <Txt s={14} w={600}>
              {e.shop}
            </Txt>
          ) : null}
          <Txt s={13} c={colors.ink2}>
            {[e.publicId, place].filter(Boolean).join(' · ')}
          </Txt>
        </View>
        {pending ? null : r.status === 'APPROVED' ? (
          <StatusChip status="approved" />
        ) : (
          <StatusChip status="rejected" />
        )}
      </View>
      {e.mobile ? (
        <Pressable
          onPress={() => void Linking.openURL(`tel:${e.mobile}`)}
          accessibilityRole="link"
          accessibilityLabel={t('requests.call', { name: e.name })}
          style={({ pressed }) => [styles.line, pressed && styles.pressed]}
        >
          <Icon name="phone" size={16} color={colors.ink2} />
          <Txt s={14} w={700}>
            {formatMobile(e.mobile)}
          </Txt>
        </Pressable>
      ) : null}
      <View style={styles.line}>
        <Icon name="clock" size={16} color={colors.ink2} />
        <Txt s={13} w={600} c={colors.ink2}>
          {pending
            ? t('requests.asked', { date: dayMonthYear(new Date(r.requestedAt)) })
            : r.status === 'APPROVED'
              ? t('requests.approvedOn', { date: decided })
              : t('requests.rejectedOn', { date: decided })}
        </Txt>
      </View>
      {!pending && r.rejectReason ? (
        <Txt s={13} lh={1.45} c={colors.ink2}>
          {t('requests.reason', { reason: r.rejectReason })}
        </Txt>
      ) : null}
      {pending ? (
        <View style={styles.actions}>
          <Button
            label={t('requests.reject')}
            icon="close"
            variant="secondary"
            disabled={disabled}
            onPress={onReject}
            style={styles.flex}
          />
          <Button label={t('requests.approve')} icon="check" disabled={disabled} onPress={onApprove} style={styles.flex} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.85 },
  content: { paddingTop: 16, gap: 14, paddingBottom: 24 },
  card: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 20,
    padding: 16,
    gap: 10,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.redTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 28 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  sheetActions: { gap: 10, marginTop: 6 },
});
