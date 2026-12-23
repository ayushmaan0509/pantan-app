import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { ApiError, type PartnerSummary } from '@/api';
import { Icon } from '@/components/icons';
import { Field, Txt } from '@/components/ui';
import { useDistributorLookup } from '@/hooks/api';
import { colors } from '@/theme';
import { normaliseCode } from '@/utils/qr';

const LOOKUP_DEBOUNCE_MS = 400;

/**
 * The distributor ID field's state (ADR-0014 §2, "Change distributor"): looks the typed DS- ID
 * up 400 ms after typing stops. `message` is the reason it can't be used (the server's words for
 * a pending, paused or closed distributor), or a server error set after Send.
 */
export function useDistributorPicker() {
  const { t } = useTranslation('approval');
  const tc = useTranslation('common').t;
  const [value, setValue] = useState('');
  const [serverError, setServerError] = useState<string | null>(null);
  const typed = normaliseCode(value);
  const [lookupId, setLookupId] = useState('');
  useEffect(() => {
    const h = setTimeout(() => setLookupId(typed), LOOKUP_DEBOUNCE_MS);
    return () => clearTimeout(h);
  }, [typed]);
  const lookup = useDistributorLookup(lookupId);
  const settled = lookupId === typed && typed.length > 0;
  const found: PartnerSummary | undefined = settled && lookup.isSuccess ? lookup.data : undefined;
  const err = settled && lookup.isError ? lookup.error : null;
  const lookupMessage = !err
    ? null
    : err instanceof ApiError && err.code === 'NOT_FOUND'
      ? t('distributorPicker.notFound')
      : err instanceof ApiError && (err.code === 'NOT_ACTIVE' || err.code === 'VALIDATION')
        ? err.message
        : err instanceof ApiError && err.code === 'NETWORK'
          ? tc('errors.network')
          : tc('errors.generic');
  return {
    value,
    setValue: (v: string) => {
      setValue(v.toUpperCase());
      setServerError(null);
    },
    found: serverError ? undefined : found,
    checking: typed.length > 0 && (!settled || lookup.isFetching),
    message: serverError ?? lookupMessage,
    setServerError,
  };
}

export function DistributorPickerField({ picker }: { picker: ReturnType<typeof useDistributorPicker> }) {
  const { t } = useTranslation('approval');
  const f = picker.found;
  return (
    <View style={styles.wrap}>
      <Field
        label={t('distributorPicker.label')}
        icon="idCard"
        placeholder={t('distributorPicker.placeholder')}
        value={picker.value}
        onChangeText={picker.setValue}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={12}
        hint={t('distributorPicker.hint')}
      />
      {f ? (
        <View style={styles.found} accessibilityLiveRegion="polite">
          <View style={styles.foundIcon}>
            <Icon name="truck" size={22} color={colors.ink} />
          </View>
          <View style={styles.flex}>
            <Txt s={16} w={700}>
              {f.name}
            </Txt>
            <Txt s={13} c={colors.greenText}>
              {[f.publicId, (f.serviceAreas ?? [f.location]).join(', ')].filter(Boolean).join(' · ')}
            </Txt>
          </View>
          <Icon name="check" size={18} color={colors.greenText} strokeWidth={2.8} />
        </View>
      ) : picker.message ? (
        <Txt s={13} w={600} c={colors.red} accessibilityLiveRegion="polite">
          {picker.message}
        </Txt>
      ) : picker.checking ? (
        <Txt s={13} c={colors.ink2}>
          {t('distributorPicker.checking')}
        </Txt>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  flex: { flex: 1, gap: 2 },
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
});
