import { DistApproved } from './DistApproved';
import { OTP } from './OTP';
import { SignupDealer } from './SignupDealer';
import { SignupDetails } from './SignupDetails';
import { SignupDistributor } from './SignupDistributor';
import { SignupDone } from './SignupDone';
import { SignupElectrician } from './SignupElectrician';
import { SignupReview } from './SignupReview';
import { SignupReviewDistributor } from './SignupReviewDistributor';
import { SignupRole } from './SignupRole';

/** signup screens, keyed by route name (src/app/navigation/routes.ts). */
export const screens = {
  SignupRole,
  SignupDetails,
  OTP,
  SignupElectrician,
  SignupDone,
  SignupDealer,
  SignupReview,
  SignupDistributor,
  SignupReviewDistributor,
  DistApproved,
};
