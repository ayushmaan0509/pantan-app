import { countUpAt, easeOutCubic } from '../countUp';
import { giftNamesLine, giftProgress, giftTimeline, hereIndex, nextGift, readyCount, spotlightGift } from '../gifts';

const bicycle = { id: 'GF-00001', name: 'Bicycle', points: 500 };
const motorcycle = { id: 'GF-00002', name: 'Motorcycle', points: 1000 };
const fan = { id: 'GF-00003', name: 'Fan', points: 500 };

describe('milestone gifts (ADR-0022)', () => {
  it('progress is the points available now, capped at the gift', () => {
    expect(giftProgress(500, 450)).toEqual({ fraction: 0.9, short: 50, ready: false });
    expect(giftProgress(500, 500)).toEqual({ fraction: 1, short: 0, ready: true });
    expect(giftProgress(500, 1200)).toEqual({ fraction: 1, short: 0, ready: true });
    expect(giftProgress(500, -10)).toEqual({ fraction: 0, short: 500, ready: false });
  });

  it('counts the gifts he can redeem', () => {
    expect(readyCount([bicycle, motorcycle], 499)).toBe(0);
    expect(readyCount([bicycle, motorcycle], 700)).toBe(1);
    expect(readyCount([bicycle, motorcycle], 1000)).toBe(2);
  });

  it('spotlights the dearest gift he can redeem, else the cheapest', () => {
    expect(spotlightGift([], 1000)).toBeNull();
    expect(spotlightGift([motorcycle, bicycle], 100)).toBe(bicycle);
    expect(spotlightGift([motorcycle, bicycle], 700)).toBe(bicycle);
    expect(spotlightGift([bicycle, motorcycle], 1500)).toBe(motorcycle);
    // Ties keep Pantan's order.
    expect(spotlightGift([fan, bicycle, motorcycle], 600)).toBe(fan);
    expect(spotlightGift([motorcycle, fan, bicycle], 0)).toBe(fan);
  });
});

describe('Avail Gifts and the timeline (ADR-0024)', () => {
  const iron = { id: 'GF-00011', name: 'Steam Iron', points: 500 };
  const kettle = { id: 'GF-00012', name: 'Electric Kettle', points: 1000 };
  const trip = { id: 'GF-00013', name: 'Holiday Trip', points: 5000 };
  const kit = { id: 'GF-00014', name: 'Toolkit', points: 1000 };

  it('the next gift is the cheapest he can’t reach yet, else the dearest', () => {
    expect(nextGift([], 100)).toBeNull();
    expect(nextGift([trip, kettle, iron], 0)).toBe(iron);
    expect(nextGift([trip, kettle, iron], 500)).toBe(kettle);
    expect(nextGift([trip, kettle, iron], 4999)).toBe(trip);
    expect(nextGift([iron, trip, kettle], 9000)).toBe(trip);
    // Ties keep Pantan's order.
    expect(nextGift([kit, kettle, iron], 600)).toBe(kit);
    expect(nextGift([kettle, kit], 2000)).toBe(kettle);
  });

  it('lists gifts from fewest points up, with "You are here" after the last one reached', () => {
    const at = (available: number) =>
      giftTimeline([trip, kettle, iron, kit], available).map((r) =>
        r.kind === 'gift' ? `${r.gift.name}${r.reached ? '◉' : '○'}` : r.kind === 'here' ? `here:${r.points}` : 'start',
      );
    expect(at(0)).toEqual(['start', 'here:0', 'Steam Iron○', 'Electric Kettle○', 'Toolkit○', 'Holiday Trip○']);
    expect(at(-20)).toEqual(['start', 'here:0', 'Steam Iron○', 'Electric Kettle○', 'Toolkit○', 'Holiday Trip○']);
    expect(at(500)).toEqual(['start', 'Steam Iron◉', 'here:500', 'Electric Kettle○', 'Toolkit○', 'Holiday Trip○']);
    expect(at(1250)).toEqual(['start', 'Steam Iron◉', 'Electric Kettle◉', 'Toolkit◉', 'here:1250', 'Holiday Trip○']);
    expect(at(5000)).toEqual(['start', 'Steam Iron◉', 'Electric Kettle◉', 'Toolkit◉', 'Holiday Trip◉', 'here:5000']);
    expect(giftTimeline([], 300)).toEqual([{ kind: 'start' }, { kind: 'here', points: 300 }]);
  });

  it('rows before "You are here" are on the red part of the line', () => {
    const rows = giftTimeline([trip, kettle, iron], 1250);
    expect(hereIndex(rows)).toBe(3);
    expect(rows.slice(0, 3).every((r) => r.kind === 'start' || (r.kind === 'gift' && r.reached))).toBe(true);
    expect(rows.slice(4).every((r) => r.kind === 'gift' && !r.reached)).toBe(true);
  });

  it('the marquee lists every gift in Pantan’s order', () => {
    expect(giftNamesLine([trip, iron])).toBe('Holiday Trip  •  Steam Iron');
    expect(giftNamesLine([])).toBe('');
  });
});

describe('count-up (ADR-0024 §1)', () => {
  it('eases out from the start value to the target and lands exactly on it', () => {
    expect(easeOutCubic(-1)).toBe(0);
    expect(easeOutCubic(0.5)).toBe(0.875);
    expect(easeOutCubic(2)).toBe(1);
    expect(countUpAt(0, 1250, 0, 1000)).toBe(0);
    expect(countUpAt(0, 1250, 500, 1000)).toBe(1094);
    expect(countUpAt(0, 1250, 1000, 1000)).toBe(1250);
    expect(countUpAt(0, 1250, 5000, 1000)).toBe(1250);
    expect(countUpAt(800, 300, 500, 1000)).toBe(363);
    expect(countUpAt(0, 999, 10, 0)).toBe(999);
  });
});
