import { useState, type ComponentType, type PropsWithChildren } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CloseIcon, HelpCircleIcon, InfoIcon, KeyboardIcon } from '../../components/icons';
import { color, font, radius } from '../../theme/tokens';
import { ActionButton } from '../claim/ActionBar';
import type { QrValidationFailureReason } from './mockQrApi';

/** The white bottom sheet under the scanner. */
export function ScanSheet({ children }: PropsWithChildren) {
  const insets = useSafeAreaInsets();
  return <View style={[styles.sheet, { paddingBottom: 26 + insets.bottom }]}>{children}</View>;
}

export function ManualEntryPrompt({ onPress }: { onPress: () => void }) {
  return (
    <>
      <Text style={styles.hint}>QR code damaged or not scanning?</Text>
      <ActionButton
        label="Enter Code Manually"
        variant="outline"
        icon={<KeyboardIcon size={22} color={color.ink.primary} strokeWidth={2} />}
        onPress={onPress}
      />
    </>
  );
}

type ManualEntryFormProps = {
  value: string;
  onChangeText: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  loading: boolean;
};

export function ManualEntryForm({ value, onChangeText, onSubmit, onCancel, loading }: ManualEntryFormProps) {
  const [focused, setFocused] = useState(false);
  const canSubmit = value.trim().length > 0;

  return (
    <>
      <Text style={styles.hint}>Type the code printed below the QR on the product.</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={() => canSubmit && onSubmit()}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        editable={!loading}
        autoFocus
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        returnKeyType="done"
        placeholder="e.g. PAN-MS16-0421"
        placeholderTextColor="#8A847D"
        accessibilityLabel="Product code"
        style={[styles.input, focused && styles.inputFocused]}
      />
      <ActionButton label="Check Code" onPress={onSubmit} disabled={!canSubmit} loading={loading} />
      <ActionButton label="Cancel" variant="text" onPress={onCancel} disabled={loading} />
    </>
  );
}

export type ScanErrorReason = QrValidationFailureReason | 'request_failed';

type IconComponent = ComponentType<{ size?: number; color: string; strokeWidth?: number }>;

const ERROR_COPY: Record<
  ScanErrorReason,
  { title: string; message: string; tone: 'danger' | 'warning'; Icon: IconComponent }
> = {
  qr_already_used: {
    title: 'QR code already used',
    message: 'Points for this product have already been claimed. Each QR code can be used only once.',
    tone: 'danger',
    Icon: CloseIcon,
  },
  product_not_eligible: {
    title: 'Product not eligible',
    message: "This product isn't part of Pantan Rewards, so it can't earn points.",
    tone: 'warning',
    Icon: InfoIcon,
  },
  not_recognized: {
    title: 'Code not recognised',
    message: "This doesn't look like a Pantan product code. Check the code and try again.",
    tone: 'danger',
    Icon: HelpCircleIcon,
  },
  request_failed: {
    title: "Couldn't check the code",
    message: 'Something went wrong. Check your internet connection and try again.',
    tone: 'danger',
    Icon: InfoIcon,
  },
};

export function ScanError({ reason, onRetry }: { reason: ScanErrorReason; onRetry: () => void }) {
  const { title, message, tone, Icon } = ERROR_COPY[reason];
  const palette =
    tone === 'danger'
      ? { background: color.semantic.danger.background, ink: color.semantic.danger.textStrong }
      : { background: color.semantic.warning.background, ink: color.semantic.warning.border };

  return (
    <>
      <View style={styles.errorBody} accessibilityLiveRegion="polite">
        <View style={[styles.errorIcon, { backgroundColor: palette.background }]}>
          <Icon size={28} color={palette.ink} strokeWidth={2.2} />
        </View>
        <Text style={styles.errorTitle} accessibilityRole="header">
          {title}
        </Text>
        <Text style={styles.errorMessage}>{message}</Text>
      </View>
      <ActionButton label="Try Again" onPress={onRetry} />
    </>
  );
}

const styles = StyleSheet.create({
  sheet: {
    paddingTop: 20,
    paddingHorizontal: 20,
    backgroundColor: color.surface.card,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    gap: 12,
  },
  hint: {
    color: color.ink.secondary,
    fontSize: 15,
    fontFamily: font.family.regular,
    textAlign: 'center',
  },
  input: {
    height: 56,
    paddingHorizontal: 16,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: color.surface.fillMedium,
    backgroundColor: color.surface.card,
    color: color.ink.primary,
    fontSize: 17,
    fontFamily: font.family.semibold,
  },
  inputFocused: {
    borderColor: color.brand.primary,
  },
  errorBody: {
    alignItems: 'center',
    gap: 8,
    paddingTop: 4,
  },
  errorIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  errorTitle: {
    color: color.ink.primary,
    fontSize: 20,
    fontFamily: font.family.extrabold,
    textAlign: 'center',
  },
  errorMessage: {
    maxWidth: 320,
    color: color.ink.secondary,
    fontSize: 15,
    lineHeight: 22.5,
    fontFamily: font.family.regular,
    textAlign: 'center',
  },
});
