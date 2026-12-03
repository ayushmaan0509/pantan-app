import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';

import { goBack } from '@/app/navigation/nav';
import type { AppParamList } from '@/app/navigation/routes';
import { useScannedDealer } from '@/components/domain/approval';
import { Scanner } from '@/components/domain/redeem/Scanner';
import { toast } from '@/store/ui';
import { parseQr } from '@/utils/qr';

/**
 * Reads the dealer's QR for "Your dealer" (ADR-0013 §2), from sign-up step 4 or Change Dealer.
 * It only reads the ID and hands it back; the field that opened it looks the dealer up, so the
 * electrician still sees the shop name before he confirms. Any other QR gets a plain message.
 */
export function ScanDealerQr(_: NativeStackScreenProps<AppParamList, 'ScanDealerQr'>) {
  const { t } = useTranslation('approval');
  return (
    <Scanner
      title={t('scanDealer.title')}
      variant="partner"
      hint={t('scanDealer.hint')}
      sheetText={t('scanDealer.sheetText')}
      manualLabel={t('scanDealer.manual')}
      onManual={goBack}
      simulate="DEALER"
      onScan={async (payload) => {
        const q = parseQr(payload);
        if (q.kind === 'DEALER') {
          useScannedDealer.getState().set(q.id);
          goBack();
          return;
        }
        toast(t('scanDealer.notDealer'));
      }}
    />
  );
}
