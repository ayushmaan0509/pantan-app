import { ChangeDealer } from './ChangeDealer';
import { ChangeDistributor } from './ChangeDistributor';
import { DealerElectricians, DistDealers } from './DealerElectricians';
import { ScanDealerQr } from './ScanDealerQr';

/** ADR-0013/0014 screens (dealer and distributor approval), keyed by route name (src/app/navigation/routes.ts). */
export const screens = {
  ScanDealerQr,
  ChangeDealer,
  DealerElectricians,
  ChangeDistributor,
  DistDealers,
};
