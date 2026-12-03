// List of locale files. Add a namespace to NAMESPACES in index.ts and here.
import en_common from "./locales/en/common.json";
import en_auth from "./locales/en/auth.json";
import en_signup from "./locales/en/signup.json";
import en_home from "./locales/en/home.json";
import en_redeem from "./locales/en/redeem.json";
import en_receiver from "./locales/en/receiver.json";
import en_content from "./locales/en/content.json";
import en_profile from "./locales/en/profile.json";
import en_demo from "./locales/en/demo.json";
import en_approval from "./locales/en/approval.json";
import en_custom from "./locales/en/custom.json";
import bn_common from "./locales/bn/common.json";
import bn_auth from "./locales/bn/auth.json";
import bn_signup from "./locales/bn/signup.json";
import bn_home from "./locales/bn/home.json";
import bn_redeem from "./locales/bn/redeem.json";
import bn_receiver from "./locales/bn/receiver.json";
import bn_content from "./locales/bn/content.json";
import bn_profile from "./locales/bn/profile.json";
import bn_demo from "./locales/bn/demo.json";
import bn_approval from "./locales/bn/approval.json";
import bn_custom from "./locales/bn/custom.json";
import hi_common from "./locales/hi/common.json";
import hi_auth from "./locales/hi/auth.json";
import hi_signup from "./locales/hi/signup.json";
import hi_home from "./locales/hi/home.json";
import hi_redeem from "./locales/hi/redeem.json";
import hi_receiver from "./locales/hi/receiver.json";
import hi_content from "./locales/hi/content.json";
import hi_profile from "./locales/hi/profile.json";
import hi_demo from "./locales/hi/demo.json";
import hi_approval from "./locales/hi/approval.json";
import hi_custom from "./locales/hi/custom.json";

export const resources = {
  en: {
    common: en_common,
    auth: en_auth,
    signup: en_signup,
    home: en_home,
    redeem: en_redeem,
    receiver: en_receiver,
    content: en_content,
    profile: en_profile,
    demo: en_demo,
    approval: en_approval,
    custom: en_custom,
  },
  bn: {
    common: bn_common,
    auth: bn_auth,
    signup: bn_signup,
    home: bn_home,
    redeem: bn_redeem,
    receiver: bn_receiver,
    content: bn_content,
    profile: bn_profile,
    demo: bn_demo,
    approval: bn_approval,
    custom: bn_custom,
  },
  hi: {
    common: hi_common,
    auth: hi_auth,
    signup: hi_signup,
    home: hi_home,
    redeem: hi_redeem,
    receiver: hi_receiver,
    content: hi_content,
    profile: hi_profile,
    demo: hi_demo,
    approval: hi_approval,
    custom: hi_custom,
  },
} as const;
