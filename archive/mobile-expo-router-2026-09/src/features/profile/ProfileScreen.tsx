import { useRouter, type Href } from 'expo-router';
import type { ComponentType } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  BrochureIcon,
  ChevronRightIcon,
  EditIcon,
  GlobeIcon,
  HelpCircleIcon,
  HistoryIcon,
  IdCardIcon,
  LogOutIcon,
  MapPinIcon,
  PhoneIcon,
  ShieldCheckIcon,
  StoreIcon,
} from '../../components/icons';
import { ScreenContainer } from '../../components/ScreenContainer';
import { TabScreenHeader } from '../../components/TabScreenHeader';
import { useMockStore } from '../../mocks/mockStore';
import { color, font, radius } from '../../theme/tokens';
import { MOCK_ELECTRICIAN_ID, MOCK_LANGUAGE_LABEL } from './mockProfile';

type IconComponent = ComponentType<{ size?: number; color: string; strokeWidth?: number }>;

// Placeholder routes added alongside this screen; typed routes don't include them until regenerated.
const EDIT_PROFILE: Href = '/edit-profile';
const LANGUAGE: Href = '/language';
const TERMS: Href = '/terms';

export function ProfileScreen() {
  const router = useRouter();
  const user = useMockStore((s) => s.user);
  const dealerName = useMockStore((s) => s.dealer.name);

  const details: { label: string; value: string; Icon: IconComponent }[] = [
    { label: 'Mobile Number', value: user.phone, Icon: PhoneIcon },
    { label: 'Electrician ID', value: MOCK_ELECTRICIAN_ID, Icon: IdCardIcon },
    { label: 'Dealer', value: dealerName, Icon: StoreIcon },
    { label: 'Location', value: user.location, Icon: MapPinIcon },
  ];

  const actions: { label: string; Icon: IconComponent; value?: string; onPress: () => void }[] = [
    { label: 'Edit Profile', Icon: EditIcon, onPress: () => router.push(EDIT_PROFILE) },
    {
      label: 'Reward History',
      Icon: HistoryIcon,
      onPress: () => router.push('/rewards/history', { withAnchor: true }),
    },
    {
      label: 'Language',
      Icon: GlobeIcon,
      value: MOCK_LANGUAGE_LABEL,
      onPress: () => router.push(LANGUAGE),
    },
    { label: 'Help & Support', Icon: HelpCircleIcon, onPress: () => router.push('/help') },
    // Prototype sent this to Help, which has no Terms content (spec Login knownIssue).
    { label: 'Terms & Conditions', Icon: BrochureIcon, onPress: () => router.push(TERMS) },
  ];

  return (
    <ScreenContainer edges={['top']}>
      <TabScreenHeader title="My Profile" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.identityCard}>
          <View style={styles.avatar}>
            <Text style={styles.initials}>{user.initials}</Text>
          </View>
          <View style={styles.identity}>
            <Text style={styles.name}>{user.fullName}</Text>
            <View style={styles.verified}>
              <ShieldCheckIcon size={16} color={color.semantic.success.text} strokeWidth={2.4} />
              <Text style={styles.verifiedText}>{user.roleLabel}</Text>
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit profile"
            onPress={() => router.push(EDIT_PROFILE)}
            style={({ pressed }) => [styles.editButton, pressed && styles.pressed]}
          >
            <EditIcon size={22} color={color.ink.primary} strokeWidth={2} />
          </Pressable>
        </View>

        <View style={styles.detailsCard}>
          {details.map(({ label, value, Icon }, i) => (
            <View
              key={label}
              style={[styles.detailRow, i < details.length - 1 && styles.divider]}
            >
              <Icon size={22} color={color.ink.secondary} strokeWidth={2} />
              <Text style={styles.detailLabel}>{label}</Text>
              <Text style={styles.detailValue}>{value}</Text>
            </View>
          ))}
        </View>

        <View style={styles.actionsCard}>
          {actions.map(({ label, Icon, value, onPress }) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={value ? `${label}, ${value}` : label}
              onPress={onPress}
              style={({ pressed }) => [
                styles.actionRow,
                styles.divider,
                styles.actionRowDivided,
                pressed && styles.pressed,
              ]}
            >
              <Icon size={24} color={color.ink.primary} strokeWidth={2} />
              <Text style={styles.actionLabel}>{label}</Text>
              {value != null && <Text style={styles.actionValue}>{value}</Text>}
              <ChevronRightIcon size={20} color={color.ink.secondary} strokeWidth={2} />
            </Pressable>
          ))}
          <Pressable
            accessibilityRole="button"
            onPress={() => router.replace('/login')}
            style={({ pressed }) => [styles.actionRow, pressed && styles.pressed]}
          >
            <LogOutIcon size={24} color={color.semantic.danger.textStrong} strokeWidth={2} />
            <Text style={[styles.actionLabel, styles.logoutLabel]}>Logout</Text>
          </Pressable>
        </View>

        <Text style={styles.version}>Pantan Rewards · Version 1.0</Text>
      </ScrollView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingTop: 4,
    paddingHorizontal: 20,
    paddingBottom: 20,
    gap: 14,
  },
  identityCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    padding: 20,
    borderRadius: 24,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
  },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: color.brand.tint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: {
    color: color.brand.primary,
    fontSize: 26,
    fontFamily: font.family.extrabold,
  },
  identity: {
    flex: 1,
    gap: 4,
  },
  name: {
    color: color.ink.primary,
    fontSize: 22,
    fontFamily: font.family.extrabold,
  },
  verified: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  verifiedText: {
    color: color.semantic.success.text,
    fontSize: 14,
    fontFamily: font.family.bold,
  },
  editButton: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: color.surface.fillLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailsCard: {
    paddingVertical: 2,
    paddingHorizontal: 18,
    borderRadius: radius.xl,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
  },
  divider: {
    borderBottomWidth: 1,
    borderBottomColor: color.surface.border,
  },
  // CSS min-height excludes the 1px bottom border; RN's minHeight includes it.
  actionRowDivided: {
    minHeight: 61,
  },
  detailLabel: {
    flex: 1,
    color: color.ink.secondary,
    fontSize: 15,
    fontFamily: font.family.regular,
  },
  detailValue: {
    color: color.ink.primary,
    fontSize: 16,
    fontFamily: font.family.bold,
    textAlign: 'right',
  },
  actionsCard: {
    paddingHorizontal: 18,
    borderRadius: radius.xl,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 60,
  },
  actionLabel: {
    flex: 1,
    color: color.ink.primary,
    fontSize: 16,
    fontFamily: font.family.bold,
  },
  actionValue: {
    color: color.ink.secondary,
    fontSize: 15,
    fontFamily: font.family.regular,
  },
  logoutLabel: {
    color: color.semantic.danger.textStrong,
  },
  pressed: {
    opacity: 0.7,
  },
  version: {
    textAlign: 'center',
    color: color.ink.secondary,
    fontSize: 13,
    fontFamily: font.family.regular,
  },
});
