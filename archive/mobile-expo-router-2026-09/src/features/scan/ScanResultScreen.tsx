import { Redirect, useRouter } from 'expo-router';
import { useRef, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { BackHeader } from '../../components/BackHeader';
import { CheckIcon, InfoIcon, PointsIcon, ScanIcon, StoreIcon, TagIcon } from '../../components/icons';
import { ScreenContainer } from '../../components/ScreenContainer';
import { submitClaim, useMockStore } from '../../mocks/mockStore';
import { color, font, radius } from '../../theme/tokens';
import { ActionBar, ActionButton } from '../claim/ActionBar';
import { formatNumber, MOCK_DEALER_LOCATION } from '../claim/mockClaimDisplay';
import { ProductThumb } from '../claim/ProductThumb';
import { clearLastValidation, getLastValidation } from './lastValidation';

/**
 * spec/ui/screens.yaml electrician.ScanResult — shows the product from the validate response
 * Scan already fetched; never re-calls validate itself.
 */
export function ScanResultScreen() {
  const router = useRouter();
  const [validation] = useState(getLastValidation);
  const dealerName = useMockStore((s) => s.dealer.name);
  const submittingRef = useRef(false);

  if (!validation) return <Redirect href="/scan" />;
  const { product } = validation;

  const onSubmit = () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    const id = submitClaim({ productName: product.name, points: product.points });
    clearLastValidation();
    router.replace({ pathname: '/claim/[id]/submitted', params: { id } });
  };

  return (
    <ScreenContainer edges={['top', 'left', 'right']}>
      <BackHeader title="Product Found" onBack={() => router.dismissTo('/scan')} />
      <ScrollView style={styles.main} contentContainerStyle={styles.content}>
        <View style={styles.verified}>
          <CheckIcon size={20} color={color.semantic.success.text} strokeWidth={2.8} />
          <Text style={styles.verifiedText}>QR code verified</Text>
        </View>

        <View style={[styles.card, styles.productCard]}>
          <ProductThumb boxSize={88} artSize={76} boxRadius={radius.lg} />
          <View style={styles.productCopy}>
            <Text style={styles.eyebrow}>PRODUCT NAME</Text>
            <Text style={styles.productName}>{product.name}</Text>
            <Text style={styles.productVariant}>{product.variant}</Text>
          </View>
        </View>

        <View style={styles.rewardCard}>
          <View style={styles.rewardIcon}>
            <PointsIcon size={30} color={color.semantic.warning.border} strokeWidth={2} />
          </View>
          <View style={styles.rewardCopy}>
            <Text style={[styles.eyebrow, styles.rewardInk]}>POTENTIAL REWARD</Text>
            <Text style={styles.rewardPoints}>+{formatNumber(product.points)} Points</Text>
            <Text style={styles.rewardValue}>Worth ₹{formatNumber(product.valueInr)}</Text>
          </View>
        </View>

        <View style={[styles.card, styles.detailsCard]}>
          <DetailRow
            icon={<TagIcon size={22} color={color.ink.secondary} />}
            label="Purchase Value"
            value={<Text style={styles.detailValue}>₹{formatNumber(product.purchaseValueInr)}</Text>}
          />
          <DetailRow
            icon={<StoreIcon size={22} color={color.ink.secondary} />}
            label="Dealer"
            value={
              <View style={styles.dealerValue}>
                <Text style={styles.detailValue}>{dealerName}</Text>
                <Text style={styles.dealerLocation}>{MOCK_DEALER_LOCATION}</Text>
              </View>
            }
          />
          <DetailRow
            icon={<ScanIcon size={22} color={color.ink.secondary} />}
            label="Product Code"
            value={<Text style={styles.detailValue}>{product.code}</Text>}
            last
          />
        </View>

        <View style={styles.note}>
          <InfoIcon size={20} color={color.ink.secondary} />
          <Text style={styles.noteText}>
            Your dealer will check this claim. Points are added after dealer approval.
          </Text>
        </View>
      </ScrollView>

      <ActionBar>
        <ActionButton label="Submit Claim" onPress={onSubmit} />
        <ActionButton label="Scan a different product" variant="text" onPress={() => router.dismissTo('/scan')} />
      </ActionBar>
    </ScreenContainer>
  );
}

function DetailRow({ icon, label, value, last }: { icon: ReactNode; label: string; value: ReactNode; last?: boolean }) {
  return (
    <View style={[styles.detailRow, !last && styles.detailRowDivider]}>
      {icon}
      <Text style={styles.detailLabel}>{label}</Text>
      {value}
    </View>
  );
}

const styles = StyleSheet.create({
  main: {
    flex: 1,
  },
  content: {
    paddingTop: 8,
    paddingHorizontal: 20,
    paddingBottom: 24,
    gap: 14,
  },
  verified: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: color.semantic.success.background,
  },
  verifiedText: {
    color: color.semantic.success.text,
    fontSize: 15,
    fontFamily: font.family.bold,
  },
  card: {
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
    borderRadius: radius.xl,
  },
  productCard: {
    padding: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  productCopy: {
    flex: 1,
    gap: 6,
  },
  eyebrow: {
    color: color.ink.secondary,
    fontSize: 12,
    letterSpacing: 1.2,
    fontFamily: font.family.extrabold,
  },
  productName: {
    color: color.ink.primary,
    fontSize: 21,
    lineHeight: 25.2,
    fontFamily: font.family.extrabold,
  },
  productVariant: {
    color: color.ink.secondary,
    fontSize: 14,
    fontFamily: font.family.regular,
  },
  rewardCard: {
    padding: 18,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: '#F3DFB8',
    backgroundColor: color.semantic.warning.background,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  rewardIcon: {
    width: 54,
    height: 54,
    borderRadius: radius.lg,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rewardCopy: {
    flex: 1,
    gap: 2,
  },
  rewardInk: {
    color: color.semantic.warning.text,
  },
  rewardPoints: {
    color: color.semantic.warning.text,
    fontSize: 30,
    lineHeight: 33,
    fontFamily: font.family.extrabold,
  },
  rewardValue: {
    color: color.semantic.warning.text,
    fontSize: 14,
    fontFamily: font.family.regular,
  },
  detailsCard: {
    paddingVertical: 4,
    paddingHorizontal: 18,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
  },
  detailRowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: color.surface.border,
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
  dealerValue: {
    alignItems: 'flex-end',
    gap: 2,
  },
  dealerLocation: {
    color: color.ink.secondary,
    fontSize: 13,
    fontFamily: font.family.medium,
    textAlign: 'right',
  },
  note: {
    flexDirection: 'row',
    gap: 10,
  },
  noteText: {
    flex: 1,
    color: color.ink.secondary,
    fontSize: 14,
    lineHeight: 21,
    fontFamily: font.family.regular,
  },
});
