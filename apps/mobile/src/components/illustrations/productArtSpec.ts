import type { ProductKind } from '@/api/types';

/**
 * What ProductArt draws for a product. Pantan's sheet has no photos (ADR-0010), so the picture
 * is worked out from the product's group, name, series and full name: "8M Hz Slim Wooden Color
 * Plate" becomes an 8-module wooden plate, "DP 32A Mini Modular" a double-pole breaker.
 *
 * Pure and cheap: plain string tests, no state. Kept apart from the SVG so it can be unit-tested.
 */

/** The fields ProductArt reads. A `Product` fits as-is. */
export interface ArtInput {
  /** Group id: 'switches', 'plates', 'mcbs'… */
  category?: string;
  name: string;
  series?: string;
  fullName?: string;
  kind?: ProductKind;
}

export type FinishName =
  'white' | 'silver' | 'wooden' | 'cherry' | 'black' | 'cyan' | 'champagne' | 'brown' | 'gold';

export interface Finish {
  face: string;
  /** Thickness / outer edge. */
  edge: string;
  /** Recesses, pressed halves. */
  shade: string;
  /** Highlights. */
  hi: string;
  /** Text and marks drawn on the face. */
  mark: string;
  /** Plate cut-outs. */
  cavity: string;
}

export const FINISHES: Record<FinishName, Finish> = {
  white: {
    face: '#FFFFFF',
    edge: '#CFC8BF',
    shade: '#ECE8E2',
    hi: '#FFFFFF',
    mark: '#B9B1A7',
    cavity: '#8F8880',
  },
  silver: {
    face: '#D3D8DE',
    edge: '#8E96A0',
    shade: '#BCC3CB',
    hi: '#F1F3F6',
    mark: '#7D858F',
    cavity: '#6F7780',
  },
  wooden: {
    face: '#9B6234',
    edge: '#5E3818',
    shade: '#7D4C24',
    hi: '#B67C47',
    mark: '#6E4220',
    cavity: '#3A2210',
  },
  cherry: {
    face: '#A3172F',
    edge: '#640B1B',
    shade: '#841227',
    hi: '#CC3A52',
    mark: '#E58C9A',
    cavity: '#3D0610',
  },
  black: {
    face: '#333235',
    edge: '#0F0E10',
    shade: '#262528',
    hi: '#56555A',
    mark: '#77757A',
    cavity: '#0B0A0C',
  },
  cyan: {
    face: '#2D8EBF',
    edge: '#1A5F82',
    shade: '#2477A1',
    hi: '#5DB2DC',
    mark: '#A9D8EE',
    cavity: '#123D54',
  },
  champagne: {
    face: '#D8C29C',
    edge: '#A48A60',
    shade: '#C4AC84',
    hi: '#EBDDC3',
    mark: '#9C845C',
    cavity: '#7F6A49',
  },
  brown: {
    face: '#5C3722',
    edge: '#351F12',
    shade: '#4A2C1B',
    hi: '#7A4C30',
    mark: '#9A6A4C',
    cavity: '#22130A',
  },
  gold: {
    face: '#E2B64A',
    edge: '#A47C1E',
    shade: '#C99C33',
    hi: '#F4D584',
    mark: '#8A6516',
    cavity: '#7A5A12',
  },
};

export type SwitchVariant = 'oneway' | 'twoway' | 'bell' | 'blank' | 'fuse' | 'neon' | 'starter';
export type SwitchStyle = 'regular' | 'flat' | 'vivo' | 'jumbo';
export type SocketPins = 'two' | 'three' | 'combo' | 'intl' | 'tv' | 'phone' | 'usb';
export type AccessoryKind =
  | 'holder'
  | 'angleHolder'
  | 'pendant'
  | 'rose'
  | 'plugTop'
  | 'multiplug'
  | 'roundPlate'
  | 'combined'
  | 'tester'
  | 'footLamp'
  | 'doorbell'
  | 'cameraBox'
  | 'cord'
  | 'strip'
  | 'generic';

export type ArtSpec =
  | {
      t: 'plate';
      finish: FinishName;
      cols: number;
      rows: number;
      /** chrome = chrome inner bezel (Silverline, S/L…); slim = thin frame; curvia = rounded, chrome border. */
      style: 'plain' | 'chrome' | 'slim' | 'curvia';
    }
  | {
      t: 'switch';
      finish: FinishName;
      mods: 1 | 2;
      variant: SwitchVariant;
      style: SwitchStyle;
      heavy: boolean;
      indicator: boolean;
      /** Non-modular piano ("bolt") body. */
      bolt: boolean;
    }
  | {
      t: 'socket';
      finish: FinishName;
      mods: 1 | 2;
      pins: SocketPins;
      heavy: boolean;
      shutter: boolean;
      bolt: boolean;
    }
  | {
      t: 'reg';
      finish: FinishName;
      mods: 1 | 2;
      steps: number;
      dimmer: boolean;
      indicator: boolean;
      bolt: boolean;
    }
  | { t: 'mcb'; finish: FinishName; poles: 1 | 2; rating?: number }
  | { t: 'box'; finish: FinishName; cols: number; rows: number; surface: boolean }
  | { t: 'acc'; finish: FinishName; which: AccessoryKind; count: number; accent?: string };

const FINISH_TESTS: [RegExp, FinishName][] = [
  [/wood/, 'wooden'],
  [/cherry/, 'cherry'],
  [/black/, 'black'],
  [/cyan|blue/, 'cyan'],
  [/champagne/, 'champagne'],
  [/brown|bakelite/, 'brown'],
  [/\bgold\b/, 'gold'],
  [/\bsilver\b/, 'silver'],
  [/white|porcelain/, 'white'],
];

function testFinish(text: string): FinishName | null {
  for (const [re, f] of FINISH_TESTS) if (re.test(text)) return f;
  return null;
}

/**
 * The finish a series or product name states, or null when it doesn't name one ("Regular",
 * "Jumbo"). The series wins, so a row matches its series chip ("Platina Silver", although the
 * sheet's full name says "Champagne Gold / Silver Grey"); then the full name's last bracket
 * ("… (Metallic Silver Finish)"), then the name. "Silverline" / "Silvera" are white plates with
 * a chrome bezel, not silver.
 */
export function finishOf(
  input: Pick<ArtInput, 'name' | 'series' | 'fullName' | 'category'>,
): FinishName | null {
  const full = (input.fullName ?? '').toLowerCase();
  const bracket = full.includes('(') ? full.slice(full.lastIndexOf('(')) : '';
  return (
    testFinish((input.series ?? '').toLowerCase()) ??
    testFinish(bracket) ??
    testFinish(input.name.toLowerCase()) ??
    (input.category === 'silver-series' ? 'silver' : null)
  );
}

/** A series' finish swatch for the series chips (Plates, Non-Modular), or null if it has none. */
export function seriesSwatch(series: string): string | null {
  const f = testFinish(series.toLowerCase());
  return f ? FINISHES[f].face : null;
}

/** Module count from "8M", "2-Module", "1M & 2M". */
function modulesOf(name: string, full: string): number | null {
  const m = /(\d+)\s*m\b/.exec(name) ?? /(\d+)-module/.exec(full);
  return m ? Number(m[1]) : null;
}

/** Plate / box grid: columns × rows of modules. */
function grid(mods: number, square: boolean): [number, number] {
  if (square) {
    if (mods <= 4) return [2, 2];
    if (mods <= 8) return [4, 2];
    if (mods <= 12) return [4, 3];
    return [6, 3];
  }
  if (mods <= 8) return [Math.max(1, mods), 1];
  if (mods <= 10) return [5, 2];
  if (mods <= 12) return [6, 2];
  if (mods <= 16) return [8, 2];
  return [6, 3];
}

const one = (n: number | null): 1 | 2 => (n !== null && n >= 2 ? 2 : 1);

function accessory(name: string, finish: FinishName | null): ArtSpec {
  const f = finish ?? 'white';
  const acc = (
    which: AccessoryKind,
    extra: Partial<{ count: number; accent: string; finish: FinishName }> = {},
  ) => ({
    t: 'acc' as const,
    finish: extra.finish ?? f,
    which,
    count: extra.count ?? 0,
    accent: extra.accent,
  });
  const tint = /orange/.test(name)
    ? '#E8792B'
    : /rozy|rose/.test(name) && !/ceiling/.test(name)
      ? '#D9577E'
      : undefined;
  if (/pendant/.test(name)) return acc('pendant', { accent: tint });
  if (/angle/.test(name) && /holder/.test(name)) return acc('angleHolder', { accent: tint });
  if (/holder/.test(name)) return acc('holder', { accent: tint });
  if (/ceiling rose/.test(name)) return acc('rose', { count: /sq/.test(name) ? 1 : 0 });
  if (/pin top|plug top/.test(name)) return acc('plugTop', { count: /16a/.test(name) ? 1 : 0 });
  if (/multiplug|multi plug/.test(name)) return acc('multiplug', { finish: /gold/.test(name) ? 'gold' : f });
  if (/round plate/.test(name)) return acc('roundPlate');
  if (/combined/.test(name)) return acc('combined', { count: /5-in-1/.test(name) ? 5 : 3 });
  if (/tester/.test(name)) {
    return acc('tester', {
      accent: /sathi/.test(name) ? '#2F7FC1' : /star/.test(name) ? '#E0A21B' : '#D7263D',
    });
  }
  if (/foot lamp/.test(name)) return acc('footLamp', { count: /down/.test(name) ? 1 : 0 });
  if (/doorbell|door bell/.test(name)) {
    return acc('doorbell', {
      accent: /parrot/.test(name) ? '#2E9E5B' : /musical/.test(name) ? '#7A4FB5' : '#C8102E',
    });
  }
  if (/camera box/.test(name)) return acc('cameraBox', { count: /5"|5x5|5 x 5/.test(name) ? 5 : 4 });
  if (/extension|cord/.test(name)) return acc('cord');
  if (/power strip|strip/.test(name)) {
    const pair = /(\d)\s*\+\s*(\d)/.exec(name);
    const n = pair ? Number(pair[1]) + Number(pair[2]) : /galaxy/.test(name) ? 5 : 4;
    return acc('strip', { count: Math.min(n, 6), accent: /galaxy/.test(name) ? '#2F7FC1' : '#C8102E' });
  }
  return acc('generic');
}

/** Picks the picture for a product. Name keywords first, so renamed or new groups still work. */
export function describeProduct(input: ArtInput): ArtSpec {
  const name = input.name.toLowerCase();
  const full = (input.fullName ?? '').toLowerCase();
  const series = (input.series ?? '').toLowerCase();
  const group = input.category ?? '';
  const stated = finishOf(input);
  const finish: FinishName = stated ?? 'white';
  const mods = modulesOf(name, full);
  const bolt = /\bbolt\b|piano/.test(name) || group === 'non-modular';

  // Cover plates: "4M Plate", "8M Hz Slim Wooden Color Plate". Not blank modules or round plates.
  if (/plate/.test(name) && !/blank|round/.test(name) && (mods !== null || group === 'plates')) {
    const all = `${name} ${series} ${full}`;
    const style = /curvia/.test(all)
      ? 'curvia'
      : /slim/.test(all)
        ? 'slim'
        : /silverline|s\/l|chrome|silvera/.test(all)
          ? 'chrome'
          : 'plain';
    const [cols, rows] = grid(mods ?? 2, /\bsq\b|square/.test(name));
    return { t: 'plate', finish, cols, rows, style };
  }

  if (/mcb|breaker/.test(name) || group === 'mcbs') {
    const rating = /(\d+)\s*a\b/.exec(name);
    const poles = /\bdp\b|double pole/.test(`${name} ${full} ${series}`) ? 2 : 1;
    return { t: 'mcb', finish, poles, rating: rating ? Number(rating[1]) : undefined };
  }

  if (/\bbox\b/.test(name) && !/camera|lamp/.test(name)) {
    const n = mods ?? 2;
    const [cols, rows] = n <= 2 ? [2, 1] : grid(n, /\bsq\b|square/.test(name));
    return { t: 'box', finish, cols, rows, surface: /surface/.test(`${name} ${series}`) };
  }

  if (/regulator|dimmer|\bstep\b/.test(name)) {
    const steps = /(\d)\s*step/.exec(name);
    return {
      t: 'reg',
      finish,
      mods: one(mods),
      steps: steps ? Number(steps[1]) : /dimmer/.test(name) ? 0 : 4,
      dimmer: /dimmer/.test(name),
      indicator: /indicator/.test(full) || /silver \d step/.test(name),
      bolt,
    };
  }

  const socketPins: SocketPins | null = /usb/.test(name)
    ? 'usb'
    : /\btv\b|t\.v\.|antenna/.test(name)
      ? 'tv'
      : /telephone|\blan\b|rj/.test(name)
        ? 'phone'
        : /socket/.test(name) && !/extension/.test(name)
          ? /international|13a/.test(name)
            ? 'intl'
            : /2\s*\*\s*1|2-in-1|2 in 1/.test(name)
              ? 'combo'
              : /2 pin/.test(name)
                ? 'two'
                : 'three'
          : null;
  if (socketPins) {
    const heavy = /16a|universal/.test(name);
    const twoModule = mods !== null ? mods >= 2 : socketPins === 'intl' || socketPins === 'combo' || heavy;
    return {
      t: 'socket',
      finish,
      mods: bolt ? 1 : twoModule ? 2 : 1,
      pins: socketPins,
      heavy,
      shutter: /shutter|universal|conversion/.test(`${name} ${full}`),
      bolt,
    };
  }

  const variant: SwitchVariant | null = /motor starter|starter/.test(name)
    ? 'starter'
    : /fuse/.test(name)
      ? 'fuse'
      : /neon|indicator lamp|^indicator/.test(name)
        ? 'neon'
        : /blank/.test(name)
          ? 'blank'
          : /bell push/.test(name)
            ? 'bell'
            : /2-way|2 way|two way/.test(name)
              ? 'twoway'
              : /switch|1-way|one way/.test(name)
                ? 'oneway'
                : null;
  if (variant) {
    const all = `${series} ${name} ${full}`;
    const style: SwitchStyle = /jumbo/.test(all)
      ? 'jumbo'
      : /vivo/.test(all)
        ? 'vivo'
        : /flat/.test(all)
          ? 'flat'
          : 'regular';
    return {
      t: 'switch',
      finish,
      mods: variant === 'starter' ? 2 : one(mods),
      variant,
      style,
      heavy: /16a|heavy/.test(name),
      indicator: /\bwi\b|with indicator|starter/.test(`${name} ${full}`),
      bolt,
    };
  }

  if (
    group === 'accessories' ||
    /holder|rose|tester|lamp|doorbell|strip|cord|multiplug|pin top|round plate|combined/.test(name)
  ) {
    return accessory(name, stated);
  }

  // Unknown product in a known kind of group.
  switch (input.kind) {
    case 'socket':
      return { t: 'socket', finish, mods: 2, pins: 'three', heavy: false, shutter: false, bolt };
    case 'mcb':
      return { t: 'mcb', finish, poles: 1 };
    case 'fan':
      return { t: 'reg', finish, mods: 1, steps: 4, dimmer: false, indicator: false, bolt };
    case 'switch':
      return {
        t: 'switch',
        finish,
        mods: 1,
        variant: 'oneway',
        style: 'regular',
        heavy: false,
        indicator: false,
        bolt,
      };
    case 'wire':
      return accessory('extension cord', stated);
    default:
      return accessory(name, stated);
  }
}

/**
 * A stand-in product that represents a whole group on its Products-tab tile. Unknown groups
 * fall back by kind.
 */
export function categorySample(category: string, kind: ProductKind): ArtInput {
  const s: Record<string, Omit<ArtInput, 'category' | 'kind'>> = {
    switches: { name: '6A 1-Way Switch', series: 'Regular' },
    sockets: { name: '16A Socket', fullName: '(White)' },
    'support-modules': { name: 'Neon Indicator', fullName: '(White)' },
    'dimmers-regulators': { name: 'Silver 5 Step 2M', fullName: '(White)' },
    plates: { name: '4M Slim Wooden Color Plate', series: 'Slimlux Wooden' },
    'non-modular': { name: '6A Switch Bolt Brown', series: 'Brown' },
    'silver-series': { name: '6A 1-Way Switch Flat Silver', series: 'Switches' },
    boxes: { name: '4M Surface Box', series: 'Surface Boxes' },
    mcbs: { name: 'DP 32A Mini Modular', series: 'DP MCB' },
    accessories: { name: '3+3 Power Strip' },
  };
  const byKind: Record<ProductKind, string> = {
    switch: '6A 1-Way Switch',
    socket: '16A Socket',
    mcb: 'SP 32A MCB',
    fan: '4 Step Regulator',
    wire: 'Extension Cord',
    acc: 'Ceiling Rose',
  };
  return { category, kind, ...(s[category] ?? { name: byKind[kind] }) };
}
