/**
 * The six sample milestone gifts (ADR-0024 §6). The demo seeds them for electricians and dealers,
 * and supabase/scripts/sample-gifts/seed.mjs adds the same ones, with pictures, to the live
 * project for Pantan to edit. No imports, so those Node scripts can load this file directly.
 */

export interface SampleGift {
  /** File name of the picture in supabase/scripts/sample-gifts/, without `.png`. */
  slug: string;
  name: string;
  points: number;
  description: string;
}

const SAMPLE = 'Sample gift — Pantan will update the details.';

export const SAMPLE_GIFTS: readonly SampleGift[] = [
  {
    slug: 'steam-iron',
    name: 'Steam Iron',
    points: 500,
    description: `${SAMPLE} A steam iron with a non-stick soleplate, for crisp shirts every morning.`,
  },
  {
    slug: 'electric-kettle',
    name: 'Electric Kettle',
    points: 1000,
    description: `${SAMPLE} A 1.5 litre steel kettle that boils water in minutes and switches itself off.`,
  },
  {
    slug: 'bicycle',
    name: 'Bicycle',
    points: 1500,
    description: `${SAMPLE} A sturdy everyday bicycle for the ride to work or the shop.`,
  },
  {
    slug: 'smartphone',
    name: 'Smartphone',
    points: 3000,
    description: `${SAMPLE} An Android smartphone with a big screen and a battery that lasts all day.`,
  },
  {
    slug: 'holiday-trip',
    name: 'Holiday Trip',
    points: 5000,
    description: `${SAMPLE} A beach holiday for two: 3 days and 2 nights, with the hotel stay and breakfast included.`,
  },
  {
    slug: 'motorcycle',
    name: 'Motorcycle',
    points: 10000,
    description: `${SAMPLE} A 125 cc motorcycle for work and family.`,
  },
];
