import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, Subject } from 'rxjs';
import { GameEvent } from '../game/game-events';
import { GameStateService, PlayerState } from '../game/game-state.service';
import { SoundService } from './sound.service';
import { TableSoundDirector } from './table-sound-director.service';

describe('TableSoundDirector', () => {
  let events$: Subject<GameEvent>;
  let players$: BehaviorSubject<Map<string, PlayerState>>;
  let played: Array<[string, number | undefined]>;
  let director: TableSoundDirector;

  const cues = () => played.map(([cue]) => cue);
  const emit = (event: object) => events$.next({ gameId: 'g1', timestamp: '', tableId: 't1', ...event } as GameEvent);
  const deadlineIn = (ms: number) => new Date(Date.now() + ms).toISOString();

  beforeEach(() => {
    jest.useFakeTimers();
    events$ = new Subject<GameEvent>();
    players$ = new BehaviorSubject(new Map<string, PlayerState>([
      ['me', { userId: 'me', displayName: 'Me', chipCount: 1000, tableId: 't1', seatPosition: 1, buyInTotal: 1000 }],
    ]));
    played = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: GameStateService, useValue: { getEvents: () => events$, getPlayers: () => players$ } },
        { provide: SoundService, useValue: { play: (cue: string, volume?: number) => played.push([cue, volume]) } },
      ],
    });
    director = TestBed.inject(TableSoundDirector);
    director.start('me');
  });

  afterEach(() => {
    director.stop();
    jest.useRealTimers();
  });

  it('plays the sound of each action', () => {
    emit({ eventType: 'player-acted', userId: 'u2', action: { type: 'fold' }, resultingStatus: 'FOLDED' });
    emit({ eventType: 'player-acted', userId: 'u2', action: { type: 'check' }, resultingStatus: 'ACTIVE' });
    emit({ eventType: 'player-acted', userId: 'u2', action: { type: 'raise', amount: 400 }, resultingStatus: 'ACTIVE' });
    emit({ eventType: 'player-acted', userId: 'u2', action: { type: 'call', amount: 400 }, resultingStatus: 'ALL_IN' });
    expect(cues()).toEqual(['fold', 'check', 'raise', 'all-in']);
  });

  it('chimes and runs the full countdown on your own turn', () => {
    emit({ eventType: 'action-on-player', userId: 'me', actionDeadline: deadlineIn(30000) });
    expect(cues()).toEqual(['your-turn']);
    jest.advanceTimersByTime(5000);
    expect(cues()).toEqual(['your-turn', 'nudge']);
    jest.advanceTimersByTime(10000);
    expect(cues()).toEqual(['your-turn', 'nudge', 'nudge-twice']);
    jest.advanceTimersByTime(14999);
    expect(cues().slice(3)).toEqual(['tick', 'tick', 'tick', 'tick', 'tick-last']);
  });

  it('only ticks the final seconds, quietly, on someone else\'s turn', () => {
    emit({ eventType: 'action-on-player', userId: 'u2', actionDeadline: deadlineIn(30000) });
    jest.advanceTimersByTime(30000);
    expect(cues()).toEqual(['tick', 'tick', 'tick', 'tick', 'tick-last']);
    expect(played.every(([, volume]) => (volume ?? 1) < 1)).toBe(true);
  });

  it('stops the countdown as soon as the player acts', () => {
    emit({ eventType: 'action-on-player', userId: 'me', actionDeadline: deadlineIn(30000) });
    jest.advanceTimersByTime(6000);
    emit({ eventType: 'player-acted', userId: 'me', action: { type: 'check' }, resultingStatus: 'ACTIVE' });
    jest.advanceTimersByTime(30000);
    expect(cues()).toEqual(['your-turn', 'nudge', 'check']);
  });

  it('plays a bigger win sound when the local player takes a pot', () => {
    const result = (userId: string) => ({
      eventType: 'showdown-result',
      potResults: [{ potIndex: 0, potAmount: 100, winners: [{ userId, seatPosition: 1, amount: 100, handDescription: '', winningCards: [] }] }],
    });
    emit(result('u2'));
    emit(result('me'));
    expect(cues()).toEqual(['win', 'win-own']);
  });

  it('sounds only your own hole cards, and each board card', () => {
    emit({ eventType: 'hole-cards-dealt', userId: 'u2', cards: [] });
    jest.runOnlyPendingTimers();
    expect(cues()).toEqual([]);
    emit({ eventType: 'hole-cards-dealt', userId: 'me', cards: [] });
    emit({ eventType: 'community-cards-dealt', cards: [{}, {}, {}] });
    jest.runOnlyPendingTimers();
    expect(cues()).toEqual(['card', 'card', 'card', 'card', 'card']);
  });

  it('ignores other tables while the local player is seated', () => {
    emit({ eventType: 'player-acted', tableId: 't2', userId: 'u9', action: { type: 'bet', amount: 100 }, resultingStatus: 'ACTIVE' });
    expect(cues()).toEqual([]);
  });

  it('goes quiet after stop()', () => {
    emit({ eventType: 'action-on-player', userId: 'me', actionDeadline: deadlineIn(30000) });
    director.stop();
    jest.advanceTimersByTime(30000);
    emit({ eventType: 'player-acted', userId: 'u2', action: { type: 'fold' }, resultingStatus: 'FOLDED' });
    expect(cues()).toEqual(['your-turn']);
  });
});
