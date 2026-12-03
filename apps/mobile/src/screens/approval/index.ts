import { ChangeDealer } from './ChangeDealer';
import { DealerElectricians } from './DealerElectricians';
import { ScanDealerQr } from './ScanDealerQr';

/** ADR-0013 screens (dealer approval), keyed by route name (src/app/navigation/routes.ts). */
export const screens = {
  ScanDealerQr,
  ChangeDealer,
  DealerElectricians,
};
