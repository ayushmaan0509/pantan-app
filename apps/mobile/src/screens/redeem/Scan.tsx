import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { ApiError } from '@/api';
import { go, goBack } from '@/app/navigation/nav';
import type { AppParamList } from '@/app/navigation/routes';
import { GuestDealerGate, GuestLockedScreen, PausedScreen } from '@/components/domain/approval';
import { MessageSheet } from '@/components/domain/redeem/Partner';
import { Scanner } from '@/components/domain/redeem/Scanner';
import { TopBar } from '@/components/layout/Bars';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { Button, Field, Txt } from '@/components/ui';
import { refreshAppConfig, useFeature, useIsGuest, useVerifyBoxCode, useVerifyProductCode } from '@/hooks/api';
import { feedback } from '@/services/feedback';
import { toast } from '@/store/ui';
import { colors } from '@/theme';
import { buildQr } from '@/utils/qr';

type SheetState = { kind: 'none' } | { kind: 'wrongKind'; message: string } | { kind: 'paused' };

/**
 * Scan / ManualCode share one handler (BS §9.3 #16–17); so do the dealer's DealerBoxScan and
 * its ManualCode (`box`, ADR-0013 §1). OK → ScanResult; ALREADY_USED, NOT_ELIGIBLE, INVALID →
 * ScanError with the reason; WRONG_CODE_KIND (a box code in the electrician's scanner, a product
 * code in the dealer's) and FEATURE_OFF → a sheet; anything else → toast. A wrong-kind code is
 * never used up, so he can hand it to the right person.
 *
 * Resolves `true` for a definite "no", so the scanner ignores that code for a minute. A found
 * product isn't remembered here; ScanResult remembers it once claimed. A wrong-kind or paused
 * code resolves `'quiet'`: skipped silently for a minute, never called "already scanned", since
 * it wasn't used. FEATURE_OFF also re-reads the flags, so the screen turns to its paused card.
 */
function useCodeHandler(box: boolean) {
  const { t } = useTranslation('common');
  const ta = useTranslation('approval').t;
  const verifyProduct = useVerifyProductCode();
  const verifyBox = useVerifyBoxCode();
  const verify = box ? verifyBox : verifyProduct;
  const [sheet, setSheet] = useState<SheetState>({ kind: 'none' });
  const close = () => setSheet({ kind: 'none' });

  const handle = async (codeOrPayload: string): Promise<boolean | 'quiet'> => {
    try {
      const preview = await verify.mutateAsync(codeOrPayload);
      go('ScanResult', box ? { code: preview.code, box: true } : { code: preview.code });
      return false;
    } catch (e) {
      if (e instanceof ApiError) {
        // Refused (already used, wrong kind of code, not eligible, invalid, scanning paused).
        if (['ALREADY_USED', 'NOT_ELIGIBLE', 'INVALID', 'WRONG_ROLE', 'WRONG_CODE_KIND', 'FEATURE_OFF'].includes(e.code)) feedback.error();
        if (e.code === 'ALREADY_USED') {
          const m = e.meta ?? {};
          go('ScanError', {
            code: codeOrPayload,
            reason: 'ALREADY_USED',
            usedAt: typeof m.usedAt === 'string' ? m.usedAt : undefined,
            byYou: Boolean(m.byYou),
            productName: typeof m.productName === 'string' ? m.productName : undefined,
            ...(box ? { box: true } : {}),
          });
          return true;
        }
        if (e.code === 'NOT_ELIGIBLE' || e.code === 'INVALID' || e.code === 'WRONG_ROLE') {
          go('ScanError', {
            code: codeOrPayload,
            reason: e.code === 'NOT_ELIGIBLE' ? 'NOT_ELIGIBLE' : 'INVALID',
            ...(box ? { box: true } : {}),
          });
          return true;
        }
        if (e.code === 'WRONG_CODE_KIND') {
          const kind = e.meta?.kind;
          setSheet({
            kind: 'wrongKind',
            message:
              kind === 'BOX' || (kind === undefined && !box)
                ? ta('wrongKind.boxForElectrician')
                : ta('wrongKind.productForDealer'),
          });
          return 'quiet';
        }
        if (e.code === 'FEATURE_OFF') {
          setSheet({ kind: 'paused' });
          void refreshAppConfig();
          return 'quiet';
        }
        if (e.code === 'RATE_LIMITED') {
          toast(ta('errors.rateLimited'));
          return false;
        }
        if (e.code === 'NETWORK') {
          toast(t('errors.network'));
          return false;
        }
      }
      toast(t('errors.generic'));
      return false;
    }
  };

  const sheets: ReactNode = (
    <>
      <MessageSheet
        visible={sheet.kind === 'wrongKind'}
        onClose={close}
        icon="alert"
        title={ta('wrongKind.title')}
        body={sheet.kind === 'wrongKind' ? sheet.message : ''}
        action={ta('wrongKind.ok')}
      />
      <MessageSheet
        visible={sheet.kind === 'paused'}
        onClose={close}
        icon="pause"
        title={ta('paused.title')}
        body={box ? ta('paused.boxScanning') : ta('paused.scanning')}
        action={t('actions.close')}
      />
    </>
  );

  return { handle, pending: verify.isPending, sheets, sheetOpen: sheet.kind !== 'none' };
}

// ------------------------------------------------------------------ Scan

/**
 * The electrician's scanner. A guest (ADR-0013 §3) gets the "Awaiting dealer approval" card
 * instead of the camera; with the scanning flag off (ADR-0012 §4) it says scanning is paused.
 */
export function Scan(_: NativeStackScreenProps<AppParamList, 'Scan'>) {
  const { t } = useTranslation('redeem');
  const ta = useTranslation('approval').t;
  const guest = useIsGuest();
  const on = useFeature('scanning');
  if (guest) return <GuestLockedScreen title={t('scan.title')} message={ta('guest.lockedScan')} />;
  if (!on) return <PausedScreen title={t('scan.title')} message={ta('paused.scanning')} />;
  return <ProductScanner />;
}

function ProductScanner() {
  const { t } = useTranslation('redeem');
  const { handle, sheets, sheetOpen } = useCodeHandler(false);
  return (
    <Scanner
      title={t('scan.title')}
      variant="product"
      hint={t('scan.hint')}
      sheetText={t('scan.sheetText')}
      manualLabel={t('scan.manual')}
      onManual={() => go('ManualCode')}
      simulate="PRODUCT"
      paused={sheetOpen}
      onScan={handle}
    >
      {sheets}
    </Scanner>
  );
}

// ------------------------------------------------------------------ DealerBoxScan

/**
 * "Scan Box" (ADR-0013 §1): the dealer scans the code on top of a box and earns his points at
 * once, through the same result screens as the electrician's scan. Paused with dealer_box_scanning.
 */
export function DealerBoxScan(_: NativeStackScreenProps<AppParamList, 'DealerBoxScan'>) {
  const ta = useTranslation('approval').t;
  const on = useFeature('dealer_box_scanning');
  if (!on) return <PausedScreen title={ta('box.title')} message={ta('paused.boxScanning')} />;
  return (
    <GuestDealerGate title={ta('box.title')} message={ta('guestDealer.lockedBoxScan')}>
      <BoxScanner />
    </GuestDealerGate>
  );
}

function BoxScanner() {
  const ta = useTranslation('approval').t;
  const { handle, sheets, sheetOpen } = useCodeHandler(true);
  return (
    <Scanner
      title={ta('box.title')}
      variant="product"
      hint={ta('box.hint')}
      sheetText={ta('box.sheetText')}
      manualLabel={ta('box.manual')}
      onManual={() => go('ManualCode', { box: true })}
      simulate="BOX"
      paused={sheetOpen}
      onScan={handle}
    >
      {sheets}
    </Scanner>
  );
}

// ------------------------------------------------------------------ ManualCode

export function ManualCode({ route }: NativeStackScreenProps<AppParamList, 'ManualCode'>) {
  const { t } = useTranslation('redeem');
  const ta = useTranslation('approval').t;
  const box = Boolean(route.params?.box);
  const guest = useIsGuest();
  const on = useFeature(box ? 'dealer_box_scanning' : 'scanning');
  const title = box ? ta('box.manualTitle') : t('manual.title');
  if (guest) return <GuestLockedScreen title={title} message={ta(box ? 'guestDealer.lockedBoxScan' : 'guest.lockedScan')} />;
  if (!on) return <PausedScreen title={title} message={box ? ta('paused.boxScanning') : ta('paused.scanning')} />;
  return <ManualEntry box={box} />;
}

function ManualEntry({ box }: { box: boolean }) {
  const { t } = useTranslation('redeem');
  const ta = useTranslation('approval').t;
  const [code, setCode] = useState('');
  const { handle, pending, sheets } = useCodeHandler(box);
  const sample = t('manual.sample');
  return (
    <Screen
      header={<TopBar title={box ? ta('box.manualTitle') : t('manual.title')} />}
      contentStyle={styles.content}
      footer={
        <ActionBar>
          <Button
            label={t('manual.verify')}
            loading={pending}
            disabled={!code.trim()}
            onPress={() => void handle(code.trim())}
          />
          <Button label={t('manual.scanInstead')} variant="link" onPress={goBack} />
        </ActionBar>
      }
    >
      <Txt s={16} lh={1.5} c={colors.ink2}>
        {box ? ta('box.manualIntro') : t('manual.intro')}
      </Txt>
      <View style={styles.label} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <QRCode value={buildQr('PRODUCT', sample)} size={96} color={colors.ink} backgroundColor={colors.white} />
        <View style={styles.sample}>
          <Txt s={15} w={800} ls={0.06}>
            {sample}
          </Txt>
        </View>
      </View>
      <Field
        label={box ? ta('box.manualLabel') : t('manual.label')}
        icon="scan"
        value={code}
        onChangeText={(v) => setCode(v.toUpperCase())}
        autoCapitalize="characters"
        autoCorrect={false}
        autoFocus
        returnKeyType="go"
        onSubmitEditing={() => code.trim() && void handle(code.trim())}
        hint={t('manual.hint')}
      />
      {sheets}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 8, gap: 18 },
  label: {
    alignSelf: 'center',
    width: 210,
    padding: 16,
    borderRadius: 18,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    gap: 10,
  },
  sample: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: colors.red,
  },
});
