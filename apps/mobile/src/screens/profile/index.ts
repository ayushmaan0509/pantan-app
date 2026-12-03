import { EditProfile } from './EditProfile';
import { Help } from './Help';
import { About, Privacy, SocialMedia, Terms } from './Info';
import { ProfileScreen } from './Profile';
import { ReportIssue } from './ReportIssue';

/** profile screens, keyed by route name (src/app/navigation/routes.ts). */
export const screens = {
  // One parameterised component for all three roles (build spec §9 "variants").
  Profile: ProfileScreen,
  DealerProfile: ProfileScreen,
  DistProfile: ProfileScreen,
  EditProfile,
  Help,
  ReportIssue,
  SocialMedia,
  About,
  Privacy,
  Terms,
};
