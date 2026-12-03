import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GiftIcon } from '../../components/icons';
import { requestRedemption, useMockStore } from '../../mocks/mockStore';
import { color, font } from '../../theme/tokens';
import { ActionButton } from './ActionButton';
import { balanceAfterRedemption } from './derived';
import { DetailRow } from './DetailRow';
import { formatNumber } from './ledger';

type Summary = {
  thresholdPoints: number;
  rewardValueInr: number;
  balanceAfter: number;
  dealerName: string;
};

/**
 * Bottom sheet over the Rewards tab. The route is a root-stack transparentModal that fades
 * (see app/_layout.tsx), so the scrim fades with it; the sheet itself slides up on top.
 */
export function RedeemSheet() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();

  const balance = useMockStore((s) => s.account.balance);
  const thresholdPoints = useMockStore((s) => s.redeem.thresholdPoints);
  const rewardValueInr = useMockStore((s) => s.redeem.rewardValueInr);
  const dealerName = useMockStore((s) => s.dealer.name);

  // Frozen on confirm: the store drops the balance immediately, and the sheet stays on screen
  // for the replace transition — without this it would briefly show the post-redemption numbers.
  const [confirmed, setConfirmed] = useState<Summary | null>(null);
  const submitting = useRef(false);
  const animatedIn = useRef(false);
  const [translateY] = useState(() => new Animated.Value(windowHeight));

  const canRedeem = balance >= thresholdPoints;

  useEffect(() => {
    if (!confirmed && !canRedeem) router.back();
  }, [confirmed, canRedeem, router]);

  if (!confirmed && !canRedeem) return null;

  const summary: Summary = confirmed ?? {
    thresholdPoints,
    rewardValueInr,
    balanceAfter: balanceAfterRedemption(balance, thresholdPoints),
    dealerName,
  };

  const onSheetLayout = (e: LayoutChangeEvent) => {
    if (animatedIn.current) return;
    animatedIn.current = true;
    translateY.setValue(e.nativeEvent.layout.height);
    Animated.timing(translateY, {
      toValue: 0,
      duration: 300,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  };

  const onConfirm = () => {
    if (submitting.current) return;
    submitting.current = true;
    setConfirmed(summary);
    if (requestRedemption()) router.replace('/rewards/redeem/done');
    else router.back();
  };

  const close = () => {
    if (!submitting.current) router.back();
  };

  return (
    <View style={styles.root}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        onPress={close}
        style={styles.scrim}
      />
      <Animated.View
        accessibilityViewIsModal
        aria-modal
        onLayout={onSheetLayout}
        style={[
          styles.sheet,
          { paddingBottom: Math.max(26, insets.bottom), transform: [{ translateY }] },
        ]}
      >
        <View style={styles.handle} />
        <View style={styles.intro}>
          <View style={styles.iconCircle}>
            <GiftIcon size={36} color={color.brand.primary} />
          </View>
          <Text style={styles.title} accessibilityRole="header">
            Redeem ₹{formatNumber(summary.rewardValueInr)}?
          </Text>
          <Text style={styles.body}>
            {formatNumber(summary.thresholdPoints)} points will be used for this reward.
          </Text>
        </View>
        <View style={styles.summary}>
          <DetailRow label="Points used" value={`${formatNumber(summary.thresholdPoints)} Points`} />
          <DetailRow label="Reward value" value={`₹${formatNumber(summary.rewardValueInr)}`} />
          <DetailRow label="Balance after" value={`${formatNumber(summary.balanceAfter)} Points`} />
          <DetailRow label="Paid by your dealer" value={summary.dealerName} last />
        </View>
        <ActionButton label="Confirm Redemption" onPress={onConfirm} />
        <ActionButton label="Cancel" variant="secondary" onPress={close} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(20,19,18,0.55)',
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: color.surface.card,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 12,
    paddingHorizontal: 20,
    gap: 16,
  },
  handle: {
    alignSelf: 'center',
    width: 44,
    height: 5,
    borderRadius: 99,
    backgroundColor: color.surface.fillMedium,
  },
  intro: {
    alignItems: 'center',
    gap: 10,
    paddingTop: 4,
  },
  iconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: color.brand.tint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    marginTop: 4,
    color: color.ink.primary,
    fontSize: 28,
    fontFamily: font.family.extrabold,
    textAlign: 'center',
  },
  body: {
    color: color.ink.secondary,
    fontSize: 16,
    fontFamily: font.family.regular,
    textAlign: 'center',
  },
  summary: {
    borderRadius: 18,
    backgroundColor: color.surface.background,
    paddingVertical: 4,
    paddingHorizontal: 16,
  },
});
