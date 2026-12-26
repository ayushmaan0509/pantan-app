import { DealerScan, DealerSettle } from './Dealer';
import { Gifts } from './Gifts';
import { DealerHistory, DistHistory, History } from './History';
import { Redeem, RedeemConfirm, RedeemScan } from './Redeem';
import {
  DealerSettleCancelled,
  DealerSettleDone,
  DealerSettleWaiting,
  RedeemCancelled,
  RedeemDisputed,
  RedeemDone,
  RedeemPaused,
  RedeemWaiting,
} from './RedeemResults';
import { DealerRewards, DistRewards, Rewards } from './Rewards';
import { DealerBoxScan, ManualCode, Scan } from './Scan';
import { ClaimSubmitted, ScanError, ScanResult } from './ScanResult';

/** redeem screens, keyed by route name (src/app/navigation/routes.ts). */
export const screens = {
  Scan,
  ManualCode,
  ScanResult,
  ClaimSubmitted,
  ScanError,
  Rewards,
  DealerRewards,
  DistRewards,
  Redeem,
  RedeemScan,
  RedeemConfirm,
  RedeemWaiting,
  RedeemDone,
  RedeemCancelled,
  RedeemDisputed,
  RedeemPaused,
  DealerScan,
  DealerBoxScan,
  DealerSettle,
  DealerSettleWaiting,
  DealerSettleDone,
  DealerSettleCancelled,
  History,
  DealerHistory,
  DistHistory,
  Gifts,
};
