import {
  EMOTES, THROWABLES, cooldownSecondsLeft, fanSlots, findEmote, findThrowable, flightPoint, ringRadius,
} from './antics';

describe('antics registry', () => {
  it('has one entry for every name the server accepts', () => {
    // Mirrors the server's Emote and ThrowableItem enums.
    expect(EMOTES.map((e) => e.id)).toEqual(
      ['NICE_HAND', 'LAUGH', 'TILT', 'SLEEPY', 'OUCH', 'SWEATING', 'I_SEE_YOU', 'SHIP_IT']);
    expect(THROWABLES.map((t) => t.id)).toEqual(
      ['TOMATO', 'FISH', 'HORSESHOE', 'TISSUES', 'CHIP', 'BEER', 'SNOWBALL', 'ROSE']);
  });

  it('does not know a name a newer server might send', () => {
    expect(findEmote('MOONWALK')).toBeUndefined();
    expect(findThrowable('ANVIL')).toBeUndefined();
    expect(findEmote('TILT')?.label).toBe('Tilt');
    expect(findThrowable('FISH')?.word).toBe('Fish!');
  });
});

describe('ringRadius', () => {
  it('keeps the minimum radius while the buttons fit', () => {
    expect(ringRadius(3, 50, 180, 120)).toBe(120);
    expect(ringRadius(1, 50, 180, 120)).toBe(120);
  });

  it('grows the ring until neighbouring buttons no longer touch', () => {
    for (const count of [8, 12, 20]) {
      const radius = ringRadius(count, 50, 180, 60);
      const slots = fanSlots(count, radius, -Math.PI / 2, 180);
      const gap = Math.hypot(slots[1].x - slots[0].x, slots[1].y - slots[0].y);
      expect(gap).toBeGreaterThanOrEqual(50);
    }
    expect(ringRadius(20, 50, 180, 60)).toBeGreaterThan(ringRadius(8, 50, 180, 60));
  });
});

describe('fanSlots', () => {
  it('spreads buttons left to right over a half circle facing up', () => {
    const slots = fanSlots(3, 100, -Math.PI / 2, 180);
    expect(slots[0].x).toBeCloseTo(-100);
    expect(slots[0].y).toBeCloseTo(0);
    expect(slots[1].x).toBeCloseTo(0);
    expect(slots[1].y).toBeCloseTo(-100);
    expect(slots[2].x).toBeCloseTo(100);
    expect(slots[2].y).toBeCloseTo(0);
  });

  it('puts a single button straight ahead', () => {
    const [slot] = fanSlots(1, 80, 0, 180);
    expect(slot.x).toBeCloseTo(80);
    expect(slot.y).toBeCloseTo(0);
  });

  it('keeps every button on the side the fan faces', () => {
    // Facing right (a seat at the left end of the table).
    for (const slot of fanSlots(8, 100, 0, 180)) expect(slot.x).toBeGreaterThanOrEqual(-1e-9);
  });
});

describe('flightPoint', () => {
  const from = { x: 0, y: 100 };
  const to = { x: 200, y: 100 };

  it('starts and ends on the two seats', () => {
    expect(flightPoint(from, to, 0, 60)).toEqual(from);
    expect(flightPoint(from, to, 1, 60)).toEqual(to);
  });

  it('peaks half-way, above the straight line', () => {
    expect(flightPoint(from, to, 0.5, 60)).toEqual({ x: 100, y: 40 });
    expect(flightPoint(from, to, 0.5, 0)).toEqual({ x: 100, y: 100 });
  });
});

describe('cooldownSecondsLeft', () => {
  it('is zero for an item that was never thrown or is ready again', () => {
    expect(cooldownSecondsLeft(undefined, 1000)).toBe(0);
    expect(cooldownSecondsLeft(1000, 1000)).toBe(0);
    expect(cooldownSecondsLeft(500, 1000)).toBe(0);
  });

  it('rounds the wait up to whole seconds', () => {
    expect(cooldownSecondsLeft(11_000, 1000)).toBe(10);
    expect(cooldownSecondsLeft(11_000, 10_100)).toBe(1);
  });
});
