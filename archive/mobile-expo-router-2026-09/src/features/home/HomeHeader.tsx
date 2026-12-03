import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BellIcon } from '../../components/icons';
import { color, font, radius } from '../../theme/tokens';

type Props = {
  firstName: string;
  hasUnreadNotifications: boolean;
};

export function HomeHeader({ firstName, hasUnreadNotifications }: Props) {
  const router = useRouter();

  return (
    <View style={styles.header}>
      <View style={styles.greeting}>
        <Text style={styles.hello} numberOfLines={1}>
          Hello, {firstName} 👋
        </Text>
        <Text style={styles.welcome}>Welcome to Pantan</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={hasUnreadNotifications ? 'Notifications, new' : 'Notifications'}
        onPress={() => router.push('/notifications')}
        style={({ pressed }) => [styles.bell, pressed && styles.pressed]}
      >
        <BellIcon size={26} color={color.ink.primary} strokeWidth={2} />
        {hasUnreadNotifications && <View style={styles.unreadDot} />}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingTop: 18,
    paddingHorizontal: 20,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  greeting: {
    flex: 1,
    gap: 4,
  },
  hello: {
    color: color.ink.primary,
    fontSize: font.size.h1,
    fontFamily: font.family.extrabold,
    letterSpacing: -0.26,
  },
  welcome: {
    color: color.ink.secondary,
    fontSize: 16,
    fontFamily: font.family.regular,
  },
  bell: {
    width: 52,
    height: 52,
    borderRadius: radius.lg,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadDot: {
    position: 'absolute',
    top: 11,
    right: 12,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: color.brand.primary,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  pressed: {
    opacity: 0.7,
  },
});
