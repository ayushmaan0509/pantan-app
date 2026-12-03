import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import type { PartnerSummary } from '@/api';
import { go } from '@/app/navigation/nav';
import { Icon } from '@/components/icons';
import { Button, Field, Txt } from '@/components/ui';
import { useDealerLookup } from '@/hooks/api';
import { colors } from '@/theme';
import { normaliseCode, parseQr } from '@/utils/qr';

import { useDealerRequestErrorText } from './errors';
import { useScannedDealer } from './scannedDealer';

const LOOKUP_DEBOUNCE_MS = 400;

export type DealerPickerState = {
  input: string;
  setInput(v: string): void;
  /** The active dealer the typed or scanned ID belongs to, once the lookup has found him. */
  found: PartnerSummary | undefined;
  /** What to tell him under the field (not found, wrong kind of ID, or a refusal from the server). */
  message: string | null;
  checking: boolean;
  /** Show a refusal from sign-up / Change Dealer under the field until he edits it. */
  setServerError(message: string | null): void;
};

/**
 * "Your dealer" (ADR-0013 §2): a typed DL-xxxx or a scanned dealer QR, looked up 400 ms after
 * typing stops. Only a complete dealer ID is sent to the server, so half-typed IDs never count
 * as failed lookups (lookup_dealer caps failures at 30 an hour).
 */
export function useDealerPicker(): DealerPickerState {
  const { t } = useTranslation('approval');
  const errorText = useDealerRequestErrorText();
  const [input, setInputRaw] = useState('');
  const [serverError, setServerError] = useState<string | null>(null);

  const parsed = parseQr(input);
  const typedId = parsed.kind === 'DEALER' ? parsed.id : '';
  const [lookupId, setLookupId] = useState('');
  useEffect(() => {
    const h = setTimeout(() => setLookupId(typedId), LOOKUP_DEBOUNCE_MS);
    return () => clearTimeout(h);
  }, [typedId]);
  const lookup = useDealerLookup(lookupId);
  const settled = typedId !== '' && lookupId === typedId;
  const found = settled && lookup.isSuccess ? lookup.data : undefined;

  // A dealer QR read by ScanDealerQr fills the field.
  useEffect(
    () =>
      useScannedDealer.subscribe((s) => {
        if (!s.id) return;
        setInputRaw(s.id);
        setServerError(null);
        s.clear();
      }),
    [],
  );

  const typed = normaliseCode(input);
  let message: string | null = serverError;
  if (!message) {
    if (parsed.kind === 'DISTRIBUTOR') message = t('dealerPicker.notDealer');
    else if (parsed.kind !== 'DEALER' && typed.length >= 7) message = t('dealerPicker.badFormat');
    else if (settled && lookup.isError) message = errorText(lookup.error);
  }

  return {
    input,
    setInput: (v) => {
      setInputRaw(v.toUpperCase());
      setServerError(null);
    },
    found,
    message,
    checking: typedId !== '' && (!settled || lookup.isFetching) && !found,
    setServerError,
  };
}

/** The Dealer ID field, "Scan Dealer's QR", and the found dealer's card (or why not). */
export function DealerPickerField({ picker }: { picker: DealerPickerState }) {
  const { t } = useTranslation('approval');
  const { found, message, checking } = picker;
  return (
    <View style={styles.wrap}>
      <Field
        label={t('dealerPicker.label')}
        icon="store"
        value={picker.input}
        onChangeText={picker.setInput}
        placeholder={t('dealerPicker.placeholder')}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={24}
        hint={t('dealerPicker.hint')}
        error={found ? null : message}
      />
      <Button label={t('dealerPicker.scan')} icon="scan" variant="secondary" onPress={() => go('ScanDealerQr')} />
      {found ? (
        <>
          <DealerFoundCard dealer={found} />
          {message ? (
            <Txt s={13} w={600} lh={1.4} c={colors.red} accessibilityLiveRegion="polite">
              {message}
            </Txt>
          ) : null}
        </>
      ) : checking ? (
        <View style={styles.checking} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.ink2} size="small" />
          <Txt s={14} w={600} c={colors.ink2}>
            {t('dealerPicker.checking')}
          </Txt>
        </View>
      ) : null}
    </View>
  );
}

/** Green "Found" card: shop name, owner and place, so he can check it's his dealer. */
export function DealerFoundCard({ dealer, chip = true }: { dealer: PartnerSummary; chip?: boolean }) {
  const { t } = useTranslation('approval');
  const sub = [dealer.publicId, dealer.ownerName, dealer.location].filter(Boolean).join(' · ');
  return (
    <View style={styles.found} accessibilityLiveRegion="polite">
      <View style={styles.foundIcon}>
        <Icon name="store" size={22} color={colors.ink} />
      </View>
      <View style={styles.foundText}>
        <Txt s={16} w={800}>
          {dealer.name}
        </Txt>
        <Txt s={13} c="#3F5C48">
          {sub}
        </Txt>
      </View>
      {chip ? (
        <View style={styles.foundChip}>
          <Icon name="check" size={16} color={colors.greenText} strokeWidth={2.8} />
          <Txt s={13} w={800} c={colors.greenText}>
            {t('dealerPicker.found')}
          </Txt>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  checking: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 },
  found: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: colors.greenTint,
    borderWidth: 1.5,
    borderColor: colors.greenBorder,
  },
  foundIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  foundText: { flex: 1, gap: 2 },
  foundChip: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});
