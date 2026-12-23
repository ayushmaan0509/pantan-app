import { cleanMilestones, milestoneProgress } from '../milestones';

const LEVELS = [
  { name: 'Starter', points: 0 },
  { name: 'Bronze', points: 500 },
  { name: 'Silver', points: 2000 },
  { name: 'Gold', points: 5000 },
  { name: 'Platinum', points: 10000 },
];

describe('milestoneProgress (ADR-0015 §2)', () => {
  it('hides the card for an empty list', () => {
    expect(milestoneProgress([], 1234)).toBeNull();
  });

  it('starts at the first level with nothing earned', () => {
    const p = milestoneProgress(LEVELS, 0)!;
    expect(p.current.name).toBe('Starter');
    expect(p.next?.name).toBe('Bronze');
    expect(p.segment).toBe(0);
    expect(p.toNext).toBe(500);
    expect(p.position).toBe(0);
  });

  it('finds the current level, the next one and the progress through the segment', () => {
    const p = milestoneProgress(LEVELS, 1240)!;
    expect([p.index, p.current.name, p.next?.name]).toEqual([1, 'Bronze', 'Silver']);
    expect(p.toNext).toBe(760);
    expect(p.segment).toBeCloseTo(740 / 1500);
    expect(p.position).toBeCloseTo((1 + 740 / 1500) / 4);
  });

  it('reaches a level exactly at its points', () => {
    const p = milestoneProgress(LEVELS, 2000)!;
    expect([p.current.name, p.segment, p.toNext]).toEqual(['Silver', 0, 3000]);
    expect(p.position).toBeCloseTo(0.5);
  });

  it('stops at the top level', () => {
    for (const earned of [10000, 99999]) {
      const p = milestoneProgress(LEVELS, earned)!;
      expect([p.index, p.current.name, p.next, p.segment, p.toNext, p.position]).toEqual([4, 'Platinum', null, 1, 0, 1]);
    }
  });
});

describe('cleanMilestones', () => {
  it('keeps valid lists and hides missing or broken ones', () => {
    expect(cleanMilestones({ ELECTRICIAN: LEVELS, DEALER: [] })).toEqual({ ELECTRICIAN: LEVELS, DEALER: [] });
    expect(cleanMilestones(undefined)).toEqual({ ELECTRICIAN: [], DEALER: [] });
    expect(cleanMilestones({ ELECTRICIAN: [{ name: 'A', points: 5 }, { name: 'B', points: 9 }] }).ELECTRICIAN).toEqual([]);
    expect(cleanMilestones({ DEALER: [{ name: 'A', points: 0 }, { name: 'B', points: 0 }] }).DEALER).toEqual([]);
  });
});
