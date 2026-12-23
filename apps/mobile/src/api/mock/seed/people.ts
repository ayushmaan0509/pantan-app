/**
 * Seeded accounts (build spec §11.4). Every seeded account logs in with any non-empty password
 * (demo password `demo1234`). uids are fixed so a reset keeps the presenter logged in.
 */
import type { ApplicationDoc, UserDoc } from '../db';
import { absDate, type SeedTime } from './time';

export const UID = {
  nabil: 'u_nabil',
  abc: 'u_abc',
  pqr: 'u_pqr',
  sen: 'u_sen',
  kumar: 'u_kumar',
  newDist: 'u_newdist',
  xyz: 'u_xyz',
  sourav: 'u_sourav',
  mithun: 'u_mithun',
  arup: 'u_arup',
  rahul: 'u_rahul',
  imran: 'u_imran',
  /** A new electrician awaiting ABC Electricals' approval: a guest (ADR-0013 §2–3). */
  bikash: 'u_bikash',
  /** A new dealer awaiting PQR Distributors' approval: a guest dealer (ADR-0014 §2). */
  maaTara: 'u_maatara',
} as const;

/** The seeded guest electrician's sign-in (any non-empty password, like every seeded account). */
export const GUEST_ELECTRICIAN_USERNAME = 'bikash';
/** The seeded guest dealer's sign-in. */
export const GUEST_DEALER_USERNAME = 'maatara.electricals';

/** Demo Panel personas (build spec §12). */
export const PERSONA_UID = {
  ELECTRICIAN: UID.nabil,
  DEALER: UID.abc,
  DISTRIBUTOR: UID.pqr,
} as const;

export const NEW_DISTRIBUTOR_APPLICATION = 'AP-30944';

export function buildUsers(t: SeedTime): Record<string, UserDoc> {
  const joined = t.daysAgo(120).toISOString();
  const base = {
    mobileVerified: true,
    state: 'West Bengal',
    language: 'en' as const,
    createdAt: joined,
    seeded: true,
  };
  const electrician = (
    uid: string,
    name: string,
    username: string,
    publicId: string,
    mobile: string,
    city = 'Kolkata',
    pincode = '700001',
  ): UserDoc => ({
    ...base,
    uid,
    role: 'ELECTRICIAN',
    status: 'ACTIVE',
    name,
    username,
    publicId,
    mobile,
    city,
    pincode,
  });

  const users: UserDoc[] = [
    {
      ...electrician(UID.nabil, 'Nabil', 'nabil', 'PAN-10245', '9876543210'),
      email: 'nabil@example.com',
    },
    {
      ...base,
      uid: UID.abc,
      role: 'DEALER',
      status: 'ACTIVE',
      name: 'Amit Shaw',
      businessName: 'ABC Electricals',
      username: 'abc.electricals',
      email: 'abc.electricals@example.com',
      mobile: '9830011223',
      publicId: 'DL-2231',
      address: 'Shop 12, Burrabazar Market',
      locality: 'Burrabazar, Kolkata',
      city: 'Kolkata',
      pincode: '700007',
      linkedDistributorUid: UID.pqr,
      takingRedemptions: true,
    },
    {
      ...base,
      uid: UID.pqr,
      role: 'DISTRIBUTOR',
      status: 'ACTIVE',
      name: 'Sanjay Bose',
      businessName: 'PQR Distributors',
      username: 'pqr.distributors',
      email: 'pqr.distributors@example.com',
      mobile: '9831044556',
      publicId: 'DS-0417',
      issuedAt: absDate(2026, 9, 24),
      address: '2nd Floor, Strand Road',
      city: 'Kolkata',
      pincode: '700001',
      gstin: '19AAFCP0417K1Z3',
      serviceAreas: ['Kolkata', 'Howrah', 'Hooghly'],
      bankLast4: '4471',
      takingRedemptions: true,
    },
    {
      ...base,
      uid: UID.sen,
      role: 'DEALER',
      status: 'ACTIVE',
      name: 'Subrata Sen',
      businessName: 'Sen Lighting',
      username: 'sen.lighting',
      mobile: '9830021870',
      publicId: 'DL-2187',
      address: '41 Bowbazar Street',
      locality: 'Bowbazar, Kolkata',
      city: 'Kolkata',
      pincode: '700012',
      linkedDistributorUid: UID.pqr,
      // Paused: set by the history seed after its older redemptions (§11.4).
      takingRedemptions: true,
    },
    {
      ...base,
      uid: UID.kumar,
      role: 'DEALER',
      status: 'ACTIVE',
      name: 'Rajesh Kumar',
      businessName: 'Kumar Electric House',
      username: 'kumar.electric',
      mobile: '9830021540',
      publicId: 'DL-2154',
      address: '7 G.T. Road',
      locality: 'Howrah',
      city: 'Howrah',
      pincode: '711101',
      linkedDistributorUid: UID.pqr,
      takingRedemptions: true,
    },
    {
      ...base,
      uid: UID.newDist,
      role: 'DISTRIBUTOR',
      status: 'PENDING_APPROVAL',
      name: 'Vikram Sharma',
      businessName: 'Sharma Distributors',
      username: 'new.distributor',
      mobile: '9831030944',
      publicId: NEW_DISTRIBUTOR_APPLICATION,
      applicationId: NEW_DISTRIBUTOR_APPLICATION,
      address: 'City Centre, Durgapur',
      city: 'Durgapur',
      pincode: '713216',
      gstin: '19AAKFS3094E1Z8',
      serviceAreas: ['Durgapur', 'Asansol'],
      createdAt: t.daysAgo(2, 15, 20).toISOString(),
    },
    {
      // Not linked to any seeded dealer: scanning DS-0999 as ABC gives NOT_LINKED (§15 #17).
      ...base,
      uid: UID.xyz,
      role: 'DISTRIBUTOR',
      status: 'ACTIVE',
      name: 'Ramesh Gupta',
      businessName: 'XYZ Distributors',
      username: 'xyz.distributors',
      mobile: '9831009990',
      publicId: 'DS-0999',
      issuedAt: absDate(2026, 8, 2),
      address: 'Hill Cart Road',
      city: 'Siliguri',
      pincode: '734001',
      serviceAreas: ['Siliguri', 'Jalpaiguri'],
      bankLast4: '0999',
      takingRedemptions: true,
    },
    electrician(UID.sourav, 'Sourav Paul', 'sourav.paul', 'PAN-10388', '9830103880'),
    electrician(UID.mithun, 'Mithun Kar', 'mithun.kar', 'PAN-10412', '9830104120'),
    electrician(UID.arup, 'Arup Sen', 'arup.sen', 'PAN-10455', '9830104550'),
    electrician(UID.rahul, 'Rahul Das', 'rahul.das', 'PAN-10301', '9830103010', 'Howrah', '711101'),
    electrician(UID.imran, 'Imran Ali', 'imran.ali', 'PAN-10277', '9830102770'),
    {
      // Signed up this morning naming ABC Electricals; his request is seeded in dealers.ts.
      ...electrician(UID.bikash, 'Bikash Mondal', GUEST_ELECTRICIAN_USERNAME, 'PAN-10533', '9830105330', 'Kolkata', '700006'),
      status: 'PENDING_APPROVAL',
      createdAt: t.today(9, 20).toISOString(),
    },
    {
      // Signed up this morning naming PQR Distributors; his request is seeded in dealers.ts.
      ...base,
      uid: UID.maaTara,
      role: 'DEALER',
      status: 'PENDING_APPROVAL',
      name: 'Subrata Ghosh',
      businessName: 'Maa Tara Electricals',
      username: GUEST_DEALER_USERNAME,
      mobile: '9830022460',
      publicId: 'DL-2246',
      address: '12 Station Road',
      locality: 'Barasat',
      city: 'Barasat',
      pincode: '700124',
      linkedDistributorUid: UID.pqr,
      takingRedemptions: true,
      createdAt: t.today(9, 5).toISOString(),
    },
  ];
  return Object.fromEntries(users.map((u) => [u.uid, u]));
}

export function buildApplications(t: SeedTime): Record<string, ApplicationDoc> {
  return {
    [NEW_DISTRIBUTOR_APPLICATION]: {
      id: NEW_DISTRIBUTOR_APPLICATION,
      uid: UID.newDist,
      status: 'PENDING',
      submittedAt: t.daysAgo(2, 15, 25).toISOString(),
    },
  };
}
