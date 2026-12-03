import { useRouter } from 'expo-router';
import type { PropsWithChildren } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Edge } from 'react-native-safe-area-context';

import { color, font } from '../theme/tokens';
import { ArrowLeftIcon } from './icons';
import { ScreenContainer } from './ScreenContainer';

type Props = PropsWithChildren<{
  title: string;
  /** Tab roots have nothing to go back to. */
  showBack?: boolean;
  edges?: Edge[];
}>;

/** Placeholder for screens not built yet, so every Home button has a real destination. */
export function StubScreen({ title, showBack = true, edges, children }: Props) {
  const router = useRouter();

  return (
    <ScreenContainer edges={edges}>
      <View style={styles.header}>
        {showBack && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => router.back()}
            style={styles.back}
          >
            <ArrowLeftIcon size={26} color={color.ink.primary} />
          </Pressable>
        )}
        <Text style={styles.title}>{title}</Text>
      </View>
      <View style={styles.body}>
        <Text style={styles.soon}>Coming soon</Text>
        {children}
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 18,
    paddingHorizontal: 20,
    paddingBottom: 14,
  },
  back: {
    width: 44,
    height: 44,
    marginLeft: -10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: color.ink.primary,
    fontSize: font.size.h3,
    fontFamily: font.family.extrabold,
  },
  body: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
    padding: 20,
  },
  soon: {
    color: color.ink.secondary,
    fontSize: font.size.body,
    fontFamily: font.family.medium,
  },
});
