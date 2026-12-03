import { StyleSheet, Text, View } from 'react-native';

import { HeartIcon } from '../../components/icons';
import { color, font } from '../../theme/tokens';

/** Large muted sign-off at the end of the Home scroll (screens.yaml Main). Decorative only. */
export function HomeFooter() {
  return (
    <View
      style={styles.footer}
      accessible
      accessibilityLabel="Made with love by Pantan Electricals in Kolkata, India"
    >
      <View style={styles.row}>
        <Text style={styles.headline}>Made with</Text>
        <HeartIcon size={34} color={color.brand.primary} />
      </View>
      <Text style={styles.headline}>in Kolkata, India</Text>
      <View style={styles.rule} />
      <Text style={styles.byline}>
        by <Text style={styles.brand}>Pantan Electricals</Text>
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  footer: {
    paddingTop: 40,
    paddingBottom: 24,
    paddingHorizontal: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headline: {
    color: color.surface.fillMuted,
    fontSize: 38,
    lineHeight: 46,
    letterSpacing: -0.8,
    fontFamily: font.family.extrabold,
  },
  rule: {
    width: 40,
    height: 3,
    borderRadius: 2,
    marginTop: 20,
    marginBottom: 12,
    backgroundColor: color.surface.fillMedium,
  },
  byline: {
    color: color.ink.secondary,
    fontSize: font.size.body,
    fontFamily: font.family.medium,
  },
  brand: {
    color: color.ink.primary,
    fontFamily: font.family.bold,
  },
});
