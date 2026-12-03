import { useRouter, type Href } from 'expo-router';
import type { ComponentType } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { GridIcon, HistoryIcon, TagIcon } from '../../components/icons';
import { color, font } from '../../theme/tokens';

type Tile = {
  label: string;
  target: Href;
  Icon: ComponentType<{ size?: number; color: string; strokeWidth?: number }>;
};

const TILES: Tile[] = [
  { label: 'Product Catalogue', target: '/catalogue', Icon: GridIcon },
  { label: 'Reward History', target: '/rewards/history', Icon: HistoryIcon },
  { label: 'Latest Offers', target: '/offers', Icon: TagIcon },
];

export function QuickAccess() {
  const router = useRouter();

  return (
    <View style={styles.section}>
      <View style={styles.headingRow}>
        <Text style={styles.heading} accessibilityRole="header">
          Quick Access
        </Text>
      </View>
      <View style={styles.row}>
        {TILES.map(({ label, target, Icon }) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            // withAnchor puts the tab's root under a cross-tab push, so History's back goes to
            // Rewards (as in the prototype) rather than back to Home.
            onPress={() => router.push(target, { withAnchor: true })}
            style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
          >
            <View style={styles.iconBox}>
              <Icon size={24} color={color.ink.primary} strokeWidth={2} />
            </View>
            <Text style={styles.label}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 16,
  },
  headingRow: {
    minHeight: 32,
    justifyContent: 'center',
  },
  heading: {
    color: color.ink.primary,
    fontSize: 18,
    fontFamily: font.family.extrabold,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  tile: {
    flex: 1,
    gap: 10,
    padding: 14,
    minHeight: 104,
    borderRadius: 18,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
  },
  pressed: {
    opacity: 0.7,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: color.surface.fillLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    color: color.ink.primary,
    fontSize: 14,
    lineHeight: 17.5,
    fontFamily: font.family.bold,
  },
});
