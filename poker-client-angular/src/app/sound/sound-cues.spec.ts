import { countdownCues, cueForAction } from './sound-cues';

describe('cueForAction', () => {
  it('maps each action to its own sound', () => {
    expect(cueForAction('fold', 'FOLDED')).toBe('fold');
    expect(cueForAction('check', 'ACTIVE')).toBe('check');
    expect(cueForAction('call', 'ACTIVE')).toBe('call');
    expect(cueForAction('bet', 'ACTIVE')).toBe('bet');
    expect(cueForAction('raise', 'ACTIVE')).toBe('raise');
  });

  it('plays the all-in sound when chips going in leave the player all in', () => {
    expect(cueForAction('call', 'ALL_IN')).toBe('all-in');
    expect(cueForAction('raise', 'ALL_IN')).toBe('all-in');
  });

  it('is silent for an action it does not know', () => {
    expect(cueForAction('show-cards', 'ACTIVE')).toBeNull();
  });
});

describe('countdownCues', () => {
  const at = (cues: ReturnType<typeof countdownCues>) => cues.map((c) => c.atMs);

  it('on your own 30 second clock: reminders at 5 s and 15 s, then a tick for each of the last five seconds', () => {
    const cues = countdownCues(30000, true);
    expect(cues.map((c) => c.cue)).toEqual(['nudge', 'nudge-twice', 'tick', 'tick', 'tick', 'tick', 'tick-last']);
    expect(at(cues)).toEqual([5000, 15000, 25000, 26000, 27000, 28000, 29000]);
    expect(cues.every((c) => c.volume === 1)).toBe(true);
  });

  it('on someone else\'s clock: only the final ticks, quieter', () => {
    const cues = countdownCues(30000, false);
    expect(cues.map((c) => c.cue)).toEqual(['tick', 'tick', 'tick', 'tick', 'tick-last']);
    expect(cues.every((c) => c.volume < 1)).toBe(true);
  });

  it('drops a reminder that would land inside the final ticks', () => {
    const cues = countdownCues(18000, true);
    expect(cues.map((c) => c.cue)).toEqual(['nudge', 'tick', 'tick', 'tick', 'tick', 'tick-last']);
  });

  it('only ticks the seconds that are still left on a short clock', () => {
    const cues = countdownCues(2500, true);
    expect(cues.map((c) => c.cue)).toEqual(['tick', 'tick-last']);
    expect(at(cues)).toEqual([500, 1500]);
  });
});
