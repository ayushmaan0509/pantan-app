import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import { ApiError, type PartnerSummary } from '@/api';
import { Icon, type IconName } from '@/components/icons';
import { Button, Field, PartyCard, Sheet, Skeleton, Txt, VerifiedBanner } from '@/components/ui';
import { colors } from '@/theme';
import { groupIN, initials } from '@/utils/format';
import { normaliseCode } from '@/utils/qr';

/** "Dealer · DL-2231 · Burrabazar, Kolkata" */
export function usePartySubtitle() {
  const { t } = useTranslation('redeem');
  return (p: Pick<PartnerSummary, 'role' | 'publicId' | 'location'>) =>
    t('common.partySubtitle', {
      role: p.role === 'DEALER' ? t('common.roleDealer') : t('common.roleDistributor'),
      id: p.publicId,
      location: p.location,
    });
}

/** The scanned partner's card, optionally under the green "Dealer verified" banner. */
export function PartnerCard({ partner, verified }: { partner: PartnerSummary; verified?: string }) {
  const subtitle = usePartySubtitle();
  return (
    <>
      {verified ? <VerifiedBanner label={verified} /> : null}
      <PartyCard initials={initials(partner.name)} name={partner.name} subtitle={subtitle(partner)} />
    </>
  );
}

export function PartnerCardSkeleton({ verified }: { verified?: boolean }) {
  return (
    <>
      {verified ? <Skeleton height={46} radius={14} /> : null}
      <Skeleton height={90} radius={20} />
    </>
  );
}

/** Small inline-row notes ("ⓘ Minimum 100 points · 1 point = ₹1", "✓ No minimum…"). */
export function NoteLine({
  icon,
  text,
  color,
  style,
}: {
  icon: IconName;
  text: string;
  color: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.note, style]}>
      <Icon name={icon} size={15} color={color} strokeWidth={2.5} />
      <Txt s={13} w={700} c={color} style={styles.flex}>
        {text}
      </Txt>
    </View>
  );
}

/**
 * Inline notice with an optional link ("Finish your current redemption first · View"), used for
 * mapped API errors and the active-redemption guard.
 */
export function Notice({
  tone,
  title,
  body,
  link,
  onLink,
}: {
  tone: 'amber' | 'red';
  title: string;
  body?: string;
  link?: string;
  onLink?: () => void;
}) {
  const c =
    tone === 'amber'
      ? { bg: colors.amberTint, border: colors.amberBorder, fg: colors.amberText, icon: colors.amberStar }
      : { bg: colors.errorTint, border: colors.errorTint, fg: colors.errorText, icon: colors.errorText };
  return (
    <View style={[styles.notice, { backgroundColor: c.bg, borderColor: c.border }]} accessibilityRole="alert">
      <Icon name={tone === 'amber' ? 'clock' : 'alert'} size={20} color={c.icon} />
      <View style={styles.flex}>
        <Txt s={15} w={700} lh={1.4} c={c.fg}>
          {title}
        </Txt>
        {body ? (
          <Txt s={14} lh={1.45} c={c.fg}>
            {body}
          </Txt>
        ) : null}
      </View>
      {link && onLink ? (
        <Pressable onPress={onLink} hitSlop={10} accessibilityRole="link" style={styles.link}>
          <Txt s={15} w={800} c={colors.red}>
            {link}
          </Txt>
          <Icon name="chevronRight" size={16} color={colors.red} strokeWidth={2.6} />
        </Pressable>
      ) : null}
    </View>
  );
}

// ------------------------------------------------------------------ sheets

/**
 * "Enter Dealer Code" / "Enter Distributor ID": types the bare ID and resolves it like a scan.
 * `onSubmit` returns an inline error message, or null when it handled the result.
 */
export function ManualIdSheet({
  visible,
  onClose,
  title,
  label,
  hint,
  placeholder,
  onSubmit,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  label: string;
  hint: string;
  placeholder: string;
  onSubmit: (id: string) => Promise<string | null>;
}) {
  const { t } = useTranslation('redeem');
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const err = await onSubmit(normaliseCode(value));
      if (err) setError(err);
      else setValue('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      <Field
        label={label}
        icon="keyboard"
        value={value}
        onChangeText={(v) => {
          setValue(v.toUpperCase());
          setError(null);
        }}
        placeholder={placeholder}
        autoCapitalize="characters"
        autoCorrect={false}
        autoFocus
        returnKeyType="go"
        onSubmitEditing={() => value.trim() && void submit()}
        hint={hint}
        error={error}
      />
      <Button label={t('partnerScan.continue')} onPress={() => void submit()} loading={busy} disabled={!value.trim()} />
    </Sheet>
  );
}

/** Dealer scanner result sheets: NOT_LINKED and PAUSED (BS §9.4 #32). */
export function MessageSheet({
  visible,
  onClose,
  icon,
  title,
  body,
  action,
}: {
  visible: boolean;
  onClose: () => void;
  icon: IconName;
  title: string;
  body: string;
  action: string;
}) {
  return (
    <Sheet visible={visible} onClose={onClose}>
      <View style={styles.msgHead}>
        <View style={styles.msgIcon}>
          <Icon name={icon} size={30} color={colors.white} strokeWidth={2.4} />
        </View>
        <Txt s={22} w={800} align="center" accessibilityRole="header">
          {title}
        </Txt>
        <Txt s={16} lh={1.5} c={colors.ink2} align="center">
          {body}
        </Txt>
      </View>
      <Button label={action} onPress={onClose} />
    </Sheet>
  );
}

// ------------------------------------------------------------------ amount validation (UI only)

/** Live AmountPicker feedback; the API stays the authority (BELOW_MIN / INSUFFICIENT). */
export function amountError(
  value: string,
  { min, available }: { min: number; available: number },
  msg: { empty: string; min: (min: number) => string; max: (available: string) => string },
): string | null {
  const n = Number(value || '0');
  if (!value || n <= 0) return msg.empty;
  if (n < min) return msg.min(min);
  if (n > available) return msg.max(groupIN(available));
  return null;
}

/** Copy for a createRedemption error, or null for codes the screen handles by navigating. */
export function useRedemptionErrorText() {
  const { t } = useTranslation('redeem');
  const tc = useTranslation('common').t;
  return (e: unknown, partner?: PartnerSummary): string => {
    if (!(e instanceof ApiError)) return tc('errors.generic');
    const m = e.meta ?? {};
    switch (e.code) {
      case 'BELOW_MIN':
        return t('confirm.errBelowMin', { min: groupIN(Number(m.min ?? 0)) });
      case 'INSUFFICIENT':
        return t('confirm.errInsufficient', { available: groupIN(Number(m.available ?? 0)) });
      case 'ACTIVE_EXISTS':
        return t('confirm.errActive');
      case 'PAUSED':
        return t('confirm.errPaused', { name: (m.partner as PartnerSummary | undefined)?.name ?? partner?.name ?? '' });
      case 'NOT_LINKED': {
        const l = m.linked as PartnerSummary | undefined;
        return t('confirm.errNotLinked', { name: l?.name ?? '', id: l?.publicId ?? '' });
      }
      case 'NETWORK':
        return tc('errors.network');
      // ADR-0014 §3: the partner is pending, paused or closed (the server's words name him).
      case 'NOT_ACTIVE':
        return e.message;
      // ADR-0012 §4: Pantan paused redeeming (redeem_electrician / redeem_dealer).
      case 'FEATURE_OFF':
        return t('approval:paused.redeeming');
      default:
        return tc('errors.generic');
    }
  };
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
  },
  link: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 44 },
  msgHead: { alignItems: 'center', gap: 10, paddingTop: 4 },
  msgIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
});
