import type { FeatureFlag } from '@/api/types';

/**
 * Plain words for the feature switches (ADR-0012 §4, ADR-0013 §4, ADR-0014 §2, ADR-0022). The backend's admin_list_flags
 * also returns a label and a one-line description; these add what each change means for people
 * using the app, for the confirmation step. An unknown key falls back to the backend's text.
 */
type FlagCopy = {
  label: string;
  /** What users see while it's on. */
  on: string;
  /** What users see while it's off. */
  off: string;
  /** What keeps working when it's switched off. */
  inProgress: string;
};

const ALWAYS_FINISHES = 'Anything already in progress still finishes.';

const FLAG_COPY: Record<FeatureFlag, FlagCopy> = {
  signup_electrician: {
    label: 'Electrician sign-up',
    on: 'New electricians can sign up in the app.',
    off: "New electricians won't be able to sign up.",
    inProgress: `${ALWAYS_FINISHES} Electricians who already have an account aren't affected.`,
  },
  signup_dealer: {
    label: 'Dealer sign-up',
    on: 'New dealers can sign up in the app.',
    off: "New dealers won't be able to sign up.",
    inProgress: `${ALWAYS_FINISHES} Dealers who already have an account aren't affected.`,
  },
  signup_distributor: {
    label: 'Distributor applications',
    on: 'New distributors can apply in the app.',
    off: "New distributors won't be able to send an application.",
    inProgress: `${ALWAYS_FINISHES} Applications already sent stay on the Distributor applications page for you to review.`,
  },
  electrician_dealer_approval: {
    label: 'Dealer approves electricians',
    on: "A new electrician names his dealer when he signs up, and browses as a guest until that dealer approves him.",
    off: 'New electricians are active as soon as they sign up, with no dealer approval.',
    inProgress: `${ALWAYS_FINISHES} Electricians already waiting stay waiting until their dealer approves them, or you do on the Electrician requests page.`,
  },
  dealer_distributor_approval: {
    label: 'Pantan approves new dealers',
    on: "A new dealer names his distributor when he signs up, and browses as a guest until you approve him on the Dealer requests page: no box scans, cash requests or redeeming until then.",
    off: 'New dealers are active as soon as they sign up, linked to the distributor they name, with no approval.',
    inProgress: `${ALWAYS_FINISHES} Dealers already waiting stay waiting until you approve or reject them on the Dealer requests page.`,
  },
  scanning: {
    label: 'Product scanning',
    on: 'Electricians can scan the code inside the box and earn points.',
    off: "Electricians won't be able to scan products, so nobody earns points from product codes.",
    inProgress: `${ALWAYS_FINISHES} Points already credited stay where they are.`,
  },
  dealer_box_scanning: {
    label: 'Dealer box scanning',
    on: 'Dealers can scan the code on top of the box and earn their points.',
    off: "Dealers won't be able to scan box codes, so box codes don't earn.",
    inProgress: `${ALWAYS_FINISHES} Points already credited stay where they are.`,
  },
  redeem_electrician: {
    label: 'Electrician redemptions',
    on: 'Electricians can start a cash redemption at a dealer.',
    off: "Electricians won't be able to start a cash redemption at a dealer.",
    inProgress: `${ALWAYS_FINISHES} Requests already started can still be answered, confirmed, cancelled or auto-complete as usual.`,
  },
  redeem_dealer: {
    label: 'Dealer redemptions',
    on: 'Dealers can start a redemption at their distributor.',
    off: "Dealers won't be able to start a redemption at their distributor.",
    inProgress: `${ALWAYS_FINISHES} Requests already started can still be answered, confirmed, cancelled or auto-complete as usual.`,
  },
  distributor_claims: {
    label: 'Distributor claims',
    on: 'Distributors can submit claims to Pantan.',
    off: "Distributors won't be able to submit new claims to Pantan.",
    inProgress: `${ALWAYS_FINISHES} Claims already submitted can still be reviewed, approved, paid or rejected on the Claims page.`,
  },
  gifts: {
    label: 'Milestone gifts',
    on: 'Electricians and dealers see their gifts on Home and can redeem them with their points.',
    off: "The gift card and the gifts link are hidden in the app, and nobody can redeem a gift.",
    inProgress: `${ALWAYS_FINISHES} Gift requests already made can still be marked delivered or rejected on the Gifts page.`,
  },
  offers: {
    label: 'Offers and banners',
    on: 'The app shows the Offers tab and the Home banners.',
    off: 'The Offers tab and the Home banners are hidden in the app.',
    inProgress: ALWAYS_FINISHES,
  },
  catalogue: {
    label: 'Products and PDFs',
    on: 'The app shows the Products tab, catalogues and brochures.',
    off: 'The Products tab, catalogues and brochures are hidden in the app.',
    inProgress: `${ALWAYS_FINISHES} Scanning still earns points as usual.`,
  },
};

/** The switches in groups, in the order the Feature switches page shows them. */
export const FLAG_GROUPS: { title: string; note: string; keys: FeatureFlag[] }[] = [
  {
    title: 'Sign-up',
    note: 'Who can join the programme.',
    keys: ['signup_electrician', 'signup_dealer', 'signup_distributor', 'electrician_dealer_approval', 'dealer_distributor_approval'],
  },
  {
    title: 'Earning points',
    note: 'Scanning QR codes. Each box has a product code inside and a box code on top.',
    keys: ['scanning', 'dealer_box_scanning'],
  },
  {
    title: 'Cash and claims',
    note: 'Turning points into cash.',
    keys: ['redeem_electrician', 'redeem_dealer', 'distributor_claims'],
  },
  {
    title: 'Gifts',
    note: 'Redeeming points for a gift Pantan delivers (ADR-0022).',
    keys: ['gifts'],
  },
  {
    title: 'What the app shows',
    note: 'Content screens.',
    keys: ['offers', 'catalogue'],
  },
];

const KNOWN: Partial<Record<string, FlagCopy>> = FLAG_COPY;

/** The copy for a switch; one this panel doesn't know yet uses the backend's label and description. */
export function flagCopy(key: string, fallback?: { label: string; description: string }): FlagCopy {
  return (
    KNOWN[key] ?? {
      label: fallback?.label ?? key,
      on: fallback?.description ?? '',
      off: fallback?.description ?? '',
      inProgress: ALWAYS_FINISHES,
    }
  );
}

export function flagLabel(key: string): string {
  return flagCopy(key).label;
}
