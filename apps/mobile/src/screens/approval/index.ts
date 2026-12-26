import { ChangeDealer } from './ChangeDealer';
import { ChangeDistributor } from './ChangeDistributor';
import { DealerElectricians } from './DealerElectricians';
import { DistDealers } from './DistDealers';
import { ScanDealerQr } from './ScanDealerQr';

/**
 * ADR-0013/0014 screens (dealer approval of electricians, a guest dealer's distributor, and the
 * distributor's "My Dealers" since ADR-0025), keyed by route name (src/app/navigation/routes.ts).
 */
export const screens = {
  ScanDealerQr,
  ChangeDealer,
  DealerElectricians,
  ChangeDistributor,
  DistDealers,
};
