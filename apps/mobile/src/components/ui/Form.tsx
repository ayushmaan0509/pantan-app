import { type ComponentRef, forwardRef, type ReactNode, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  type TextInputProps,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { Icon, type IconName } from '@/components/icons';
import { colors, fontFamily, radii } from '@/theme';
import { groupIN } from '@/utils/format';

import { Sheet } from './Sheet';
import { Txt } from './Txt';

/* Inputs from the HTML (build spec §6.3, §8). Label 15/700, field 56 tall, radius 14,
 * 1.5 fieldBorder, icon 22, value 17/600, placeholder #8A847D/500, hint 13 ink2, error red. */

// ------------------------------------------------------------------ Field

type FieldProps = Omit<TextInputProps, 'style'> & {
  label?: string;
  icon?: IconName;
  /** e.g. the "+91" prefix block. */
  prefix?: ReactNode;
  right?: ReactNode;
  hint?: string;
  error?: string | null;
  style?: StyleProp<ViewStyle>;
  /** Locked fields (EditProfile mobile). */
  locked?: boolean;
};

type TextInputRef = ComponentRef<typeof TextInput>;

export const Field = forwardRef<TextInputRef, FieldProps>(function Field(
  { label, icon, prefix, right, hint, error, style, locked, ...input },
  ref,
) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.fieldWrap, style]}>
      {label ? (
        <Txt s={15} w={700}>
          {label}
        </Txt>
      ) : null}
      <View
        style={[
          styles.field,
          focused && styles.fieldFocused,
          error ? styles.fieldError : null,
          locked && styles.fieldLocked,
        ]}
      >
        {icon ? <Icon name={icon} size={22} color={colors.ink2} /> : null}
        {prefix}
        <TextInput
          ref={ref}
          allowFontScaling={false}
          placeholderTextColor={colors.placeholder}
          editable={!locked}
          {...input}
          onFocus={(e) => {
            setFocused(true);
            input.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            input.onBlur?.(e);
          }}
          style={styles.input}
          accessibilityLabel={input.accessibilityLabel ?? label}
        />
        {right}
      </View>
      {error ? (
        <Txt s={13} w={600} c={colors.red} accessibilityLiveRegion="polite">
          {error}
        </Txt>
      ) : hint ? (
        <Txt s={13} lh={1.4} c={colors.ink2}>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
});

/** Password with the eye toggle. */
export function PasswordField(props: Omit<FieldProps, 'secureTextEntry' | 'right'>) {
  const [shown, setShown] = useState(false);
  return (
    <Field
      icon="lock"
      autoCapitalize="none"
      autoCorrect={false}
      {...props}
      secureTextEntry={!shown}
      right={
        <Pressable
          onPress={() => setShown((v) => !v)}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={shown ? 'Hide password' : 'Show password'}
          style={styles.eye}
        >
          <Icon name="eye" size={22} color={colors.ink2} />
        </Pressable>
      }
    />
  );
}

/** The "+91" prefix block for mobile fields. */
export function MobilePrefix() {
  return (
    <View style={styles.prefix}>
      <Txt s={17} w={700}>
        +91
      </Txt>
    </View>
  );
}

// ------------------------------------------------------------------ SelectField

/** Looks like the HTML <select> (chevron at right); opens a sheet of options. */
export function SelectField({
  label,
  value,
  options,
  onChange,
  display,
  style,
}: {
  label?: string;
  value: string;
  options: readonly string[];
  onChange: (v: string) => void;
  display?: (v: string) => string;
  style?: StyleProp<ViewStyle>;
}) {
  const [open, setOpen] = useState(false);
  const show = display ?? ((v: string) => v);
  return (
    <View style={[styles.fieldWrap, style]}>
      {label ? (
        <Txt s={15} w={700}>
          {label}
        </Txt>
      ) : null}
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label ?? ''} ${show(value)}`}
        style={[styles.field, styles.select]}
      >
        <Txt s={17} w={600} style={styles.flex} numberOfLines={1}>
          {show(value)}
        </Txt>
        <Icon name="chevronDown" size={20} color={colors.ink2} />
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title={label}>
        <ScrollView style={styles.options}>
          {options.map((o) => (
            <Pressable
              key={o}
              onPress={() => {
                onChange(o);
                setOpen(false);
              }}
              style={[styles.option, o === value && styles.optionOn]}
              accessibilityRole="radio"
              accessibilityState={{ selected: o === value }}
            >
              <Txt s={17} w={o === value ? 800 : 600} c={o === value ? colors.red : colors.ink}>
                {show(o)}
              </Txt>
              {o === value ? <Icon name="check" size={20} color={colors.red} strokeWidth={2.6} /> : null}
            </Pressable>
          ))}
        </ScrollView>
      </Sheet>
    </View>
  );
}

// ------------------------------------------------------------------ Checkbox

export function Checkbox({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Pressable
      onPress={() => onChange(!checked)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      style={styles.checkRow}
    >
      <View style={[styles.checkbox, checked && styles.checkboxOn]}>
        {checked ? <Icon name="check" size={16} color={colors.white} strokeWidth={3} /> : null}
      </View>
      <Txt s={15} lh={1.45} style={styles.flex}>
        {children}
      </Txt>
    </Pressable>
  );
}

// ------------------------------------------------------------------ RadioCard

/** SignupRole card: 2 px border, selected = red border + red tint + filled red dot. */
export function RadioCard({
  icon,
  title,
  subtitle,
  selected,
  onPress,
}: {
  icon: IconName;
  title: string;
  subtitle: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      style={[styles.radioCard, selected && styles.radioCardOn]}
    >
      <View style={styles.radioIcon}>
        <Icon name={icon} size={28} color={colors.ink} />
      </View>
      <View style={styles.radioText}>
        <Txt s={19} w={800}>
          {title}
        </Txt>
        <Txt s={14} lh={1.4} c={colors.ink2}>
          {subtitle}
        </Txt>
      </View>
      <View style={[styles.radioDot, selected && styles.radioDotOn]}>
        {selected ? <View style={styles.radioDotInner} /> : null}
      </View>
    </Pressable>
  );
}

// ------------------------------------------------------------------ SegmentedControl

/** Login "Electrician | Dealer | Distributor": #ECE7E1 track, selected white pill red 14/800. */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  accessibilityLabel?: string;
}) {
  return (
    <View style={styles.segment} accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            style={[styles.segmentBtn, on && styles.segmentOn]}
          >
            <Txt s={14} w={on ? 800 : 700} c={on ? colors.red : colors.ink2}>
              {o.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

// ------------------------------------------------------------------ OtpInput

/**
 * Six boxes (48×60, 26/800, filled = 2 px ink border). One hidden TextInput drives them, which
 * gives paste and Android SMS autofill for free (build spec §9.2 #7).
 */
export function OtpInput({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: boolean }) {
  const ref = useRef<TextInputRef>(null);
  const [focused, setFocused] = useState(false);
  return (
    <Pressable onPress={() => ref.current?.focus()} style={styles.otpRow} accessibilityLabel="One-time code">
      {Array.from({ length: 6 }, (_, i) => {
        const ch = value[i] ?? '';
        const active = focused && i === Math.min(value.length, 5);
        return (
          <View
            key={i}
            style={[
              styles.otpBox,
              ch ? styles.otpFilled : null,
              active && styles.otpActive,
              error ? styles.otpError : null,
            ]}
          >
            <Txt s={26} w={800}>
              {ch}
            </Txt>
          </View>
        );
      })}
      <TextInput
        ref={ref}
        value={value}
        onChangeText={(t) => onChange(t.replace(/\D/g, '').slice(0, 6))}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        maxLength={6}
        autoFocus
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={styles.otpHidden}
        caretHidden
      />
    </Pressable>
  );
}

// ------------------------------------------------------------------ AmountPicker

/**
 * Points field with a star icon plus quick chips (selected = ink fill, as the HTML's
 * `.xyz-chip:has(input:checked)` rule). Field and chips stay in sync; the parent validates.
 */
export function AmountPicker({
  label,
  value,
  onChange,
  quick,
  max,
  allLabel = 'All',
  error,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  quick: readonly number[];
  max: number;
  allLabel?: string;
  error?: string | null;
}) {
  const n = Number(value);
  const chips = [...quick.map((q) => ({ label: groupIN(q), v: q })), { label: allLabel, v: max }];
  return (
    <View style={styles.amount}>
      <Field
        label={label}
        icon="star"
        value={value ? groupIN(Number(value)) : ''}
        onChangeText={(t) => onChange(t.replace(/\D/g, '').slice(0, 7))}
        keyboardType="number-pad"
        error={error}
      />
      <View style={styles.chips}>
        {chips.map((c, i) => {
          const on = n === c.v && (i === chips.length - 1 ? !quick.includes(max) : true);
          return (
            <Pressable
              key={c.label}
              onPress={() => onChange(String(c.v))}
              disabled={c.v > max && i !== chips.length - 1}
              accessibilityRole="radio"
              accessibilityState={{ selected: on, disabled: c.v > max }}
              style={[styles.chip, on && styles.chipOn, c.v > max && styles.chipDisabled]}
            >
              <Txt s={14} w={700} c={on ? colors.white : colors.ink}>
                {c.label}
              </Txt>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

// ------------------------------------------------------------------ Toggle

/** "Taking redemptions" switch: green when on. */
export function Toggle({ value, onChange, disabled, label }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <Switch
      value={value}
      onValueChange={onChange}
      disabled={disabled}
      accessibilityLabel={label}
      trackColor={{ false: colors.fieldBorder, true: colors.green }}
      thumbColor={colors.white}
    />
  );
}

// ------------------------------------------------------------------ FilterChips

/** History "All / Earned / Redeemed" pills: 44 tall; selected ink bg + white text. */
export function FilterPills<T extends string>({
  options,
  value,
  onChange,
  variant = 'ink',
  scroll,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  /** 'red' = Offers filter (selected red filled). */
  variant?: 'ink' | 'red';
  scroll?: boolean;
}) {
  const onBg = variant === 'red' ? colors.red : colors.ink;
  const pills = options.map((o) => {
    const on = o.value === value;
    return (
      <Pressable
        key={o.value}
        onPress={() => onChange(o.value)}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        style={[styles.pill, on ? { backgroundColor: onBg, borderColor: onBg } : null]}
      >
        <Txt s={15} w={700} c={on ? colors.white : colors.ink}>
          {o.label}
        </Txt>
      </Pressable>
    );
  });
  if (scroll) {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pills}>
        {pills}
      </ScrollView>
    );
  }
  return <View style={styles.pills}>{pills}</View>;
}

// ------------------------------------------------------------------ SearchBar

/** Catalogue search: 52 tall, radius 16, search icon, clear (×) when there's text. */
export function SearchBar({
  value,
  onChange,
  placeholder,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  autoFocus?: boolean;
}) {
  return (
    <View style={styles.search}>
      <Icon name="search" size={22} color={colors.ink2} />
      <TextInput
        allowFontScaling={false}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.placeholder}
        autoFocus={autoFocus}
        returnKeyType="search"
        style={styles.input}
        accessibilityLabel={placeholder}
      />
      {value ? (
        <Pressable onPress={() => onChange('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear search">
          <Icon name="close" size={20} color={colors.ink2} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  fieldWrap: { gap: 6 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 56,
    paddingHorizontal: 14,
    borderRadius: radii.md,
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.fieldBorder,
  },
  fieldFocused: { borderColor: colors.ink },
  fieldError: { borderColor: colors.red },
  fieldLocked: { backgroundColor: colors.mute },
  input: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    fontSize: 17,
    fontFamily: fontFamily[600],
    color: colors.ink,
    padding: 0,
    includeFontPadding: false,
  },
  eye: { width: 32, height: 44, alignItems: 'center', justifyContent: 'center' },
  prefix: {
    height: '100%',
    justifyContent: 'center',
    paddingRight: 12,
    marginRight: 2,
    borderRightWidth: 1.5,
    borderRightColor: colors.fieldBorder,
  },
  select: { paddingRight: 14 },
  options: { maxHeight: 360 },
  option: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  optionOn: {},
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 4 },
  checkbox: {
    width: 22,
    height: 22,
    marginTop: 1,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: colors.fieldBorder,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: { backgroundColor: colors.red, borderColor: colors.red },
  radioCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: radii.card,
    backgroundColor: colors.white,
    borderWidth: 2,
    borderColor: colors.line,
  },
  radioCardOn: { borderColor: colors.red, backgroundColor: colors.redTint },
  radioIcon: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: colors.mute,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioText: { flex: 1, gap: 3 },
  radioDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: colors.dotInactive,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDotOn: { borderColor: colors.red },
  radioDotInner: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.red },
  segment: {
    flexDirection: 'row',
    gap: 4,
    padding: 4,
    borderRadius: radii.md,
    backgroundColor: '#ECE7E1',
  },
  segmentBtn: { flex: 1, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  segmentOn: { backgroundColor: colors.white, boxShadow: '0 1px 3px rgba(0,0,0,0.12)' },
  otpRow: { flexDirection: 'row', justifyContent: 'space-between' },
  otpBox: {
    width: 48,
    height: 60,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderColor: colors.fieldBorder,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  otpFilled: { borderWidth: 2, borderColor: colors.ink },
  otpActive: { borderWidth: 2, borderColor: colors.red },
  otpError: { borderColor: colors.red },
  otpHidden: { position: 'absolute', opacity: 0, width: 1, height: 1 },
  amount: { gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: colors.fieldBorder,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipDisabled: { opacity: 0.4 },
  pills: { flexDirection: 'row', gap: 8 },
  pill: {
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 52,
    paddingHorizontal: 14,
    borderRadius: radii.lg,
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.fieldBorder,
  },
});
