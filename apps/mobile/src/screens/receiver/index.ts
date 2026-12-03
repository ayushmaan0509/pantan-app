import { DistClaim } from './DistClaim';
import { DistClaimDone } from './DistClaimDone';
import {
  DealerCancelNotice,
  DealerReported,
  DealerRequestDetail,
  DealerRequests,
  DistCancelNotice,
  DistReported,
  DistRequestDetail,
  DistRequests,
} from './RedemptionScreens';

/** receiver screens, keyed by route name (src/app/navigation/routes.ts). */
export const screens = {
  DealerRequests,
  DealerRequestDetail,
  DealerCancelNotice,
  DealerReported,
  DistRequests,
  DistRequestDetail,
  DistCancelNotice,
  DistReported,
  DistClaim,
  DistClaimDone,
};
