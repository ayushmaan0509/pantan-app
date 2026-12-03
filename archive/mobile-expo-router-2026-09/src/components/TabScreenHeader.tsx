import { StyleSheet, Text, View } from 'react-native';

import { color, font } from '../theme/tokens';

/** Large-title header used by tab roots without a back button (My Rewards, My Profile). */
export function TabScreenHeader({ title }: { title: string }) {
  return (
    <View style={styles.header}>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingTop: 18,
    paddingHorizontal: 20,
    paddingBottom: 10,
  },
  title: {
    color: color.ink.primary,
    fontSize: font.size.h1,
    fontFamily: font.family.extrabold,
  },
});
