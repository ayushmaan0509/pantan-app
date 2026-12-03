/**
 * MOCK CATALOGUE — stands in for GET /products, GET /products/{productId}, GET /brochures and
 * GET /brochures/{brochureId} in spec/api/openapi.yaml until the API is wired. Shapes follow
 * spec/domain/product.schema.json and spec/domain/brochure.schema.json; fields those schemas
 * don't have are marked MOCK-ONLY below.
 *
 * Entries named in xyz-rewards-prototype.html (XYZ -> Pantan) keep the prototype's values.
 * Every other product/brochure detail is ILLUSTRATIVE — added so category filtering and search
 * have something to filter — and must be replaced by the real Pantan catalogue.
 */

export type ProductCategory = 'switches' | 'sockets' | 'mcbs' | 'wires' | 'fans' | 'accessories';
export type BrochureCategory = 'switches' | 'mcbs' | 'wires' | 'fans' | 'sockets' | 'all-ranges';

export type Product = {
  id: string;
  name: string;
  category: ProductCategory;
  /** Product code, e.g. PAN-MS16-0421 — the schema's qrCodePrefix example. */
  qrCodePrefix: string;
  specifications: Record<string, string>;
  description: string;
  brochureId: string | null;
  rewardEligible: boolean;
  /** MOCK-ONLY display value — per-product points are not in product.schema.json yet (BRD-R12 pending). */
  rewardPoints: number;
  status: 'active' | 'discontinued' | 'draft';
};

export type Brochure = {
  id: string;
  title: string;
  category: BrochureCategory;
  fileUrl: string;
  fileSizeBytes: number;
  pageCount: number;
  publishedAt: string;
  status: 'published' | 'draft' | 'archived';
  /**
   * MOCK-ONLY placeholder cover art for the list thumbnail and viewer page 1, until real PDF
   * rendering exists (ADR-0001 spike). Not part of brochure.schema.json.
   */
  cover: {
    tone: 'brand' | 'dark';
    heading: string;
    highlights: string[];
    gallery: [ProductCategory, ProductCategory, ProductCategory];
  };
};

export const CATEGORIES: { id: ProductCategory; label: string }[] = [
  { id: 'switches', label: 'Switches' },
  { id: 'sockets', label: 'Sockets' },
  { id: 'mcbs', label: 'MCBs' },
  { id: 'wires', label: 'Wires' },
  { id: 'fans', label: 'Fans' },
  { id: 'accessories', label: 'Accessories' },
];

export const BROCHURE_FILTERS: { id: BrochureCategory; label: string }[] = [
  { id: 'switches', label: 'Switches' },
  { id: 'mcbs', label: 'MCBs' },
  { id: 'wires', label: 'Wires' },
  { id: 'fans', label: 'Fans' },
  { id: 'sockets', label: 'Sockets' },
];

const CATEGORY_LABELS: Record<ProductCategory | BrochureCategory, string> = {
  switches: 'Switches',
  sockets: 'Sockets',
  mcbs: 'MCBs',
  wires: 'Wires',
  fans: 'Fans',
  accessories: 'Accessories',
  'all-ranges': 'All Ranges',
};

export function categoryLabel(category: ProductCategory | BrochureCategory): string {
  return CATEGORY_LABELS[category];
}

const SPEC_LABELS: Record<string, string> = {
  currentRating: 'Current rating',
  voltage: 'Voltage',
  type: 'Type',
  colour: 'Colour',
  material: 'Material',
  size: 'Size',
  poles: 'Poles',
  breakingCapacity: 'Breaking capacity',
  conductor: 'Conductor',
  insulation: 'Insulation',
  length: 'Coil length',
  sweep: 'Sweep',
  speed: 'Speed',
  power: 'Power',
  blades: 'Blades',
  steps: 'Speed steps',
};

export function specLabel(key: string): string {
  return SPEC_LABELS[key] ?? key;
}

export const PRODUCTS: Product[] = [
  // --- From the prototype ---
  {
    id: 'modular-switch-16a',
    name: 'Pantan Modular Switch 16 A',
    category: 'switches',
    qrCodePrefix: 'PAN-MS16-0421',
    specifications: {
      currentRating: '16 A',
      voltage: '240 V AC',
      type: '1-Way',
      colour: 'White',
      material: 'Polycarbonate',
      size: '1 Module',
    },
    description:
      'A smooth, silent modular switch for homes and offices. Fits all Pantan modular plates. Easy to wire with large terminal screws.',
    brochureId: 'modular-switches-range',
    rewardEligible: true,
    rewardPoints: 100,
    status: 'active',
  },
  {
    id: 'mcb-32a-c',
    name: 'Pantan MCB 32 A · C Curve',
    category: 'mcbs',
    qrCodePrefix: 'PAN-MCB32C-0112',
    specifications: {
      currentRating: '32 A',
      voltage: '240/415 V AC',
      type: 'C Curve',
      poles: 'Single Pole',
      breakingCapacity: '10 kA',
      size: '1 Module',
    },
    description:
      'Reliable overload and short-circuit protection for lighting and power circuits. Quick-fit DIN rail mounting.',
    brochureId: 'mcb-distribution-boards',
    rewardEligible: true,
    rewardPoints: 80,
    status: 'active',
  },
  {
    id: 'ceiling-fan-1200',
    name: 'Pantan Ceiling Fan 1200 mm',
    category: 'fans',
    qrCodePrefix: 'PAN-CF1200-0310',
    specifications: {
      sweep: '1200 mm',
      speed: '380 RPM',
      power: '50 W',
      voltage: '230 V AC',
      blades: '3',
      colour: 'Brown',
    },
    description:
      'A high-air-delivery ceiling fan with a powerful copper motor. Quiet at every speed and built for everyday use.',
    brochureId: 'ceiling-wall-fans',
    rewardEligible: true,
    rewardPoints: 150,
    status: 'active',
  },
  {
    id: 'fr-wire-2-5',
    name: 'Pantan FR Wire 2.5 sq mm',
    category: 'wires',
    qrCodePrefix: 'PAN-FR25-0905',
    specifications: {
      size: '2.5 sq mm',
      conductor: 'Copper',
      insulation: 'FR PVC',
      voltage: '1100 V',
      length: '90 m',
      colour: 'Red',
    },
    description:
      'Flame-retardant copper house wire for safe, long-lasting home wiring. Sold as a 90 m coil.',
    brochureId: 'fr-house-wires',
    rewardEligible: true,
    rewardPoints: 120,
    status: 'active',
  },
  {
    id: 'socket-6a',
    name: 'Pantan 6 A Socket',
    category: 'sockets',
    qrCodePrefix: 'PAN-SK06-0218',
    specifications: {
      currentRating: '6 A',
      voltage: '240 V AC',
      type: '3-Pin',
      colour: 'White',
      material: 'Polycarbonate',
      size: '2 Module',
    },
    description:
      'A shuttered 3-pin socket for everyday appliances. Fits all Pantan modular plates.',
    brochureId: 'sockets-plates',
    rewardEligible: true,
    rewardPoints: 40,
    status: 'active',
  },
  {
    id: 'fan-regulator',
    name: 'Pantan Fan Regulator',
    category: 'fans',
    qrCodePrefix: 'PAN-FR5S-0077',
    specifications: {
      type: 'Step regulator',
      steps: '5',
      voltage: '240 V AC',
      colour: 'White',
      material: 'Polycarbonate',
      size: '2 Module',
    },
    description: 'A compact step regulator for all Pantan ceiling fans.',
    brochureId: 'ceiling-wall-fans',
    rewardEligible: true,
    rewardPoints: 40,
    status: 'active',
  },

  // --- Illustrative ---
  {
    id: 'modular-switch-6a',
    name: 'Pantan Modular Switch 6 A',
    category: 'switches',
    qrCodePrefix: 'PAN-MS06-0420',
    specifications: {
      currentRating: '6 A',
      voltage: '240 V AC',
      type: '1-Way',
      colour: 'White',
      material: 'Polycarbonate',
      size: '1 Module',
    },
    description: 'An everyday modular switch for lights and fans. Fits all Pantan modular plates.',
    brochureId: 'modular-switches-range',
    rewardEligible: true,
    rewardPoints: 50,
    status: 'active',
  },
  {
    id: 'two-way-switch-6a',
    name: 'Pantan 2-Way Switch 6 A',
    category: 'switches',
    qrCodePrefix: 'PAN-MS2W-0425',
    specifications: {
      currentRating: '6 A',
      voltage: '240 V AC',
      type: '2-Way',
      colour: 'White',
      material: 'Polycarbonate',
      size: '1 Module',
    },
    description: 'Control one light from two places, such as both ends of a staircase.',
    brochureId: 'modular-switches-range',
    rewardEligible: true,
    rewardPoints: 60,
    status: 'active',
  },
  {
    id: 'bell-push-6a',
    name: 'Pantan Bell Push Switch 6 A',
    category: 'switches',
    qrCodePrefix: 'PAN-BP06-0430',
    specifications: {
      currentRating: '6 A',
      voltage: '240 V AC',
      type: 'Push to make',
      colour: 'White',
      material: 'Polycarbonate',
      size: '1 Module',
    },
    description: 'A spring-return push switch for door bells and buzzers.',
    brochureId: 'modular-switches-range',
    rewardEligible: true,
    rewardPoints: 40,
    status: 'active',
  },
  {
    id: 'socket-16a',
    name: 'Pantan 16 A Universal Socket',
    category: 'sockets',
    qrCodePrefix: 'PAN-SK16-0220',
    specifications: {
      currentRating: '6/16 A',
      voltage: '240 V AC',
      type: '3-Pin Universal',
      colour: 'White',
      material: 'Polycarbonate',
      size: '3 Module',
    },
    description: 'Takes both 6 A and 16 A plugs — for geysers, ACs and kitchen appliances.',
    brochureId: 'sockets-plates',
    rewardEligible: true,
    rewardPoints: 70,
    status: 'active',
  },
  {
    id: 'usb-charger-socket',
    name: 'Pantan USB Charger Socket',
    category: 'sockets',
    qrCodePrefix: 'PAN-USB2-0240',
    specifications: {
      currentRating: '2.4 A',
      voltage: '240 V AC',
      type: 'Dual USB-A',
      colour: 'White',
      material: 'Polycarbonate',
      size: '1 Module',
    },
    description: 'A modular dual-USB charger for phones and tablets.',
    brochureId: 'sockets-plates',
    rewardEligible: true,
    rewardPoints: 60,
    status: 'active',
  },
  {
    id: 'mcb-16a-c',
    name: 'Pantan MCB 16 A · C Curve',
    category: 'mcbs',
    qrCodePrefix: 'PAN-MCB16C-0110',
    specifications: {
      currentRating: '16 A',
      voltage: '240/415 V AC',
      type: 'C Curve',
      poles: 'Single Pole',
      breakingCapacity: '10 kA',
      size: '1 Module',
    },
    description: 'Overload and short-circuit protection for power circuits. Quick-fit DIN rail mounting.',
    brochureId: 'mcb-distribution-boards',
    rewardEligible: true,
    rewardPoints: 60,
    status: 'active',
  },
  {
    id: 'mcb-63a-dp',
    name: 'Pantan MCB 63 A · Double Pole',
    category: 'mcbs',
    qrCodePrefix: 'PAN-MCB63D-0130',
    specifications: {
      currentRating: '63 A',
      voltage: '240/415 V AC',
      type: 'C Curve',
      poles: 'Double Pole',
      breakingCapacity: '10 kA',
      size: '2 Module',
    },
    description: 'A double-pole main switch MCB for incoming supply protection.',
    brochureId: 'mcb-distribution-boards',
    rewardEligible: true,
    rewardPoints: 120,
    status: 'active',
  },
  {
    id: 'rccb-40a',
    name: 'Pantan RCCB 40 A · 30 mA',
    category: 'mcbs',
    qrCodePrefix: 'PAN-RC40-0150',
    specifications: {
      currentRating: '40 A',
      voltage: '240 V AC',
      type: '30 mA sensitivity',
      poles: 'Double Pole',
      breakingCapacity: '10 kA',
      size: '2 Module',
    },
    description: 'Protects people from electric shock by tripping on earth leakage.',
    brochureId: 'mcb-distribution-boards',
    rewardEligible: true,
    rewardPoints: 150,
    status: 'active',
  },
  {
    id: 'fr-wire-1-5',
    name: 'Pantan FR Wire 1.5 sq mm',
    category: 'wires',
    qrCodePrefix: 'PAN-FR15-0903',
    specifications: {
      size: '1.5 sq mm',
      conductor: 'Copper',
      insulation: 'FR PVC',
      voltage: '1100 V',
      length: '90 m',
      colour: 'Yellow',
    },
    description: 'Flame-retardant copper wire for lighting circuits. Sold as a 90 m coil.',
    brochureId: 'fr-house-wires',
    rewardEligible: true,
    rewardPoints: 90,
    status: 'active',
  },
  {
    id: 'fr-wire-4',
    name: 'Pantan FR Wire 4 sq mm',
    category: 'wires',
    qrCodePrefix: 'PAN-FR40-0908',
    specifications: {
      size: '4 sq mm',
      conductor: 'Copper',
      insulation: 'FR PVC',
      voltage: '1100 V',
      length: '90 m',
      colour: 'Black',
    },
    description: 'Flame-retardant copper wire for heavy-load circuits such as ACs and geysers.',
    brochureId: 'fr-house-wires',
    rewardEligible: true,
    rewardPoints: 160,
    status: 'active',
  },
  {
    id: 'wall-fan-400',
    name: 'Pantan Wall Fan 400 mm',
    category: 'fans',
    qrCodePrefix: 'PAN-WF400-0320',
    specifications: {
      sweep: '400 mm',
      speed: '1300 RPM',
      power: '55 W',
      voltage: '230 V AC',
      blades: '3',
      colour: 'White',
    },
    description: 'An oscillating wall fan for kitchens, shops and small rooms.',
    brochureId: 'ceiling-wall-fans',
    rewardEligible: true,
    rewardPoints: 100,
    status: 'active',
  },
  {
    id: 'modular-plate-2m',
    name: 'Pantan Modular Plate 2 Module',
    category: 'accessories',
    qrCodePrefix: 'PAN-PL02-0501',
    specifications: {
      type: 'Cover plate',
      colour: 'White',
      material: 'Polycarbonate',
      size: '2 Module',
    },
    description: 'A clean cover plate for Pantan modular switches and sockets.',
    brochureId: null,
    rewardEligible: true,
    rewardPoints: 20,
    status: 'active',
  },
  {
    id: 'led-indicator',
    name: 'Pantan LED Indicator Module',
    category: 'accessories',
    qrCodePrefix: 'PAN-LED1-0510',
    specifications: {
      voltage: '240 V AC',
      type: 'Neon-free LED',
      colour: 'Red',
      size: '1 Module',
    },
    description: 'Shows at a glance when a socket or circuit is live.',
    brochureId: null,
    rewardEligible: true,
    rewardPoints: 20,
    status: 'active',
  },
  {
    id: 'concealed-box-3m',
    name: 'Pantan Concealed Box 3 Module',
    category: 'accessories',
    qrCodePrefix: 'PAN-CB03-0520',
    specifications: {
      type: 'Flush mounting box',
      material: 'GI steel',
      size: '3 Module',
    },
    description: 'A sturdy flush-mounting box for modular switch plates.',
    brochureId: null,
    rewardEligible: true,
    rewardPoints: 20,
    status: 'active',
  },
];

/** The prototype's "Popular Products" list. */
export const POPULAR_PRODUCT_IDS = ['modular-switch-16a', 'mcb-32a-c', 'ceiling-fan-1200'];

export const BROCHURES: Brochure[] = [
  {
    id: 'modular-switches-range',
    title: 'Modular Switches Range',
    category: 'switches',
    fileUrl: 'mock://brochures/modular-switches-range.pdf',
    fileSizeBytes: 4_404_019,
    pageCount: 12,
    publishedAt: '2026-01-15T00:00:00Z',
    status: 'published',
    cover: {
      tone: 'brand',
      heading: 'Modular Switches',
      highlights: [
        'Silent, smooth operation',
        'Fits all Pantan modular plates',
        'Large terminals for easy wiring',
        '6 A and 16 A options',
      ],
      gallery: ['switches', 'sockets', 'accessories'],
    },
  },
  {
    id: 'mcb-distribution-boards',
    title: 'MCB & Distribution Boards',
    category: 'mcbs',
    fileUrl: 'mock://brochures/mcb-distribution-boards.pdf',
    fileSizeBytes: 6_081_741,
    pageCount: 16,
    publishedAt: '2026-01-15T00:00:00Z',
    status: 'published',
    cover: {
      tone: 'dark',
      heading: 'MCBs & DBs',
      highlights: [
        'B and C curve options',
        '10 kA breaking capacity',
        'Quick-fit DIN rail mounting',
        'Single and double pole',
      ],
      gallery: ['mcbs', 'mcbs', 'accessories'],
    },
  },
  {
    id: 'fr-house-wires',
    title: 'FR House Wires',
    category: 'wires',
    fileUrl: 'mock://brochures/fr-house-wires.pdf',
    fileSizeBytes: 2_202_010,
    pageCount: 8,
    publishedAt: '2026-01-15T00:00:00Z',
    status: 'published',
    cover: {
      tone: 'dark',
      heading: 'FR House Wires',
      highlights: [
        'Flame-retardant PVC insulation',
        'High-conductivity copper',
        '1 to 6 sq mm sizes',
        '90 m coils',
      ],
      gallery: ['wires', 'wires', 'wires'],
    },
  },
  {
    id: 'ceiling-wall-fans',
    title: 'Ceiling & Wall Fans',
    category: 'fans',
    fileUrl: 'mock://brochures/ceiling-wall-fans.pdf',
    fileSizeBytes: 7_759_462,
    pageCount: 20,
    publishedAt: '2026-01-15T00:00:00Z',
    status: 'published',
    cover: {
      tone: 'dark',
      heading: 'Ceiling & Wall Fans',
      highlights: [
        'High air delivery',
        'Quiet copper motors',
        '400 mm to 1200 mm sweep',
        'Matching step regulators',
      ],
      gallery: ['fans', 'fans', 'switches'],
    },
  },
  {
    id: 'sockets-plates',
    title: 'Sockets & Plates',
    category: 'sockets',
    fileUrl: 'mock://brochures/sockets-plates.pdf',
    fileSizeBytes: 3_460_300,
    pageCount: 10,
    publishedAt: '2026-01-15T00:00:00Z',
    status: 'published',
    cover: {
      tone: 'dark',
      heading: 'Sockets & Plates',
      highlights: [
        'Shuttered for child safety',
        '6 A and 16 A sockets',
        'USB charger modules',
        'Matching cover plates',
      ],
      gallery: ['sockets', 'switches', 'accessories'],
    },
  },
];

export function getProduct(id: string): Product | undefined {
  return PRODUCTS.find((p) => p.id === id);
}

export function getBrochure(id: string): Brochure | undefined {
  return BROCHURES.find((b) => b.id === id);
}

export function countProducts(category: ProductCategory): number {
  return PRODUCTS.filter((p) => p.category === category).length;
}

/** Case-insensitive match on product name or code. */
export function searchProducts(query: string): Product[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return PRODUCTS.filter(
    (p) => p.name.toLowerCase().includes(q) || p.qrCodePrefix.toLowerCase().includes(q),
  );
}

export function formatFileSize(bytes: number): string {
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}
