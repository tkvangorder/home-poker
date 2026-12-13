import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SimpleChange } from '@angular/core';

import { ActionPanelComponent } from './action-panel.component';
import { SETTINGS_STORAGE_KEY, STEP_UNIT_STORAGE_KEY } from './bet-format';
import { TableState } from '../../game/game-state.service';
import { PlayerAction } from '../../game/game-commands';

function tableState(overrides: Partial<TableState>): TableState {
  return {
    tableId: 't',
    tableStatus: 'PLAYING',
    handNumber: 1,
    dealerPosition: 1,
    smallBlindPosition: 2,
    bigBlindPosition: 3,
    smallBlindAmount: 25,
    bigBlindAmount: 50,
    communityCards: [],
    pots: [],
    potTotal: 0,
    phase: 'PRE_FLOP_BETTING',
    potResults: null,
    seatCards: new Map(),
    seatSummaries: new Map(),
    lastAction: null,
    actionPosition: 3,
    actionDeadline: null,
    callAmount: 0,
    currentBet: 50,
    minimumRaise: 50,
    actionSeq: 0,
    rebuy: null,
    ...overrides,
  };
}

function setInputs(
  fixture: ComponentFixture<ActionPanelComponent>,
  cmp: ActionPanelComponent,
  ts: TableState,
  chips: number,
  seat: number
): void {
  cmp.tableState = ts;
  cmp.playerChipCount = chips;
  cmp.seatPosition = seat;
  cmp.ngOnChanges({
    tableState: new SimpleChange(null, ts, true),
    playerChipCount: new SimpleChange(null, chips, true),
  });
  fixture.detectChanges();
}

describe('ActionPanelComponent', () => {
  let fixture: ComponentFixture<ActionPanelComponent>;
  let cmp: ActionPanelComponent;
  let emitted: PlayerAction[];

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [ActionPanelComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(ActionPanelComponent);
    cmp = fixture.componentInstance;
    emitted = [];
    cmp.playerAction.subscribe((a) => emitted.push(a));
  });

  describe('BB option to check after SB calls (the reported bug)', () => {
    it('hasBetToCall is false when this seat already matched the bet', () => {
      const ts = tableState({ currentBet: 50, callAmount: 0, actionPosition: 3 });
      setInputs(fixture, cmp, ts, 1000, 3);
      expect(cmp.hasBetToCall).toBe(false);
    });

    it('still labels the second action button "Raise" because there is an open bet', () => {
      const ts = tableState({ currentBet: 50, callAmount: 0, actionPosition: 3 });
      setInputs(fixture, cmp, ts, 1000, 3);
      expect(cmp.hasOpenBet).toBe(true);
    });

    it('emits a check action when the call button is clicked', () => {
      const ts = tableState({ currentBet: 50, callAmount: 0, actionPosition: 3 });
      setInputs(fixture, cmp, ts, 1000, 3);
      cmp.checkOrCall();
      expect(emitted).toEqual([{ type: 'check' }]);
    });

    it('emits a raise (not a bet) when submitBet is clicked, since there is an open bet', () => {
      const ts = tableState({ currentBet: 50, callAmount: 0, actionPosition: 3 });
      setInputs(fixture, cmp, ts, 1000, 3);
      cmp.betAmount = 100;
      cmp.submitBet();
      expect(emitted).toEqual([{ type: 'raise', amount: 100 }]);
    });
  });

  describe('Outstanding call', () => {
    it('emits a call with the seat-specific amount, not the table currentBet', () => {
      const ts = tableState({ currentBet: 50, callAmount: 25, actionPosition: 2 });
      setInputs(fixture, cmp, ts, 1000, 2);
      expect(cmp.hasBetToCall).toBe(true);
      expect(cmp.callAmount).toBe(25);
      cmp.checkOrCall();
      expect(emitted).toEqual([{ type: 'call', amount: 25 }]);
    });
  });

  describe('No bet on table', () => {
    it('shows Check + Bet (not Raise) and emits bet on submit', () => {
      const ts = tableState({
        phase: 'FLOP_BETTING',
        currentBet: 0,
        callAmount: 0,
        minimumRaise: 50,
        actionPosition: 3,
      });
      setInputs(fixture, cmp, ts, 1000, 3);
      expect(cmp.hasBetToCall).toBe(false);
      expect(cmp.hasOpenBet).toBe(false);
      cmp.checkOrCall();
      expect(emitted).toEqual([{ type: 'check' }]);

      emitted.length = 0;
      cmp.betAmount = 200;
      cmp.submitBet();
      expect(emitted).toEqual([{ type: 'bet', amount: 200 }]);
    });
  });

  describe('preset bets (one click places the bet)', () => {
    it('Min raises to the minimum legal raise-to amount (currentBet + minimumRaise)', () => {
      const ts = tableState({ currentBet: 50, callAmount: 25, minimumRaise: 100, actionPosition: 2 });
      setInputs(fixture, cmp, ts, 1000, 2);
      cmp.setMin();
      expect(emitted).toEqual([{ type: 'raise', amount: 150 }]);
    });

    it('½ Pot bets half the total pot', () => {
      const ts = tableState({
        phase: 'FLOP_BETTING',
        currentBet: 0,
        callAmount: 0,
        pots: [{ amount: 400, seatPositions: [2, 3] }],
        minimumRaise: 50,
      });
      setInputs(fixture, cmp, ts, 1000, 3);
      cmp.setHalfPot();
      expect(emitted).toEqual([{ type: 'bet', amount: 200 }]);
    });

    it('Pot bets the full pot, clamped to the stack', () => {
      const ts = tableState({
        phase: 'FLOP_BETTING',
        currentBet: 0,
        callAmount: 0,
        pots: [{ amount: 300, seatPositions: [2, 3] }],
        minimumRaise: 50,
      });
      setInputs(fixture, cmp, ts, 1000, 3);
      cmp.setFullPot();
      expect(emitted).toEqual([{ type: 'bet', amount: 300 }]);

      emitted.length = 0;
      setInputs(fixture, cmp, ts, 120, 3);
      cmp.setFullPot();
      expect(emitted).toEqual([{ type: 'bet', amount: 120 }]);
    });

    describe('pot sizing counts the bets made on this street', () => {
      const bettor = { seatPosition: 2, userId: 'a', status: 'ACTIVE' as const, chipCount: 800, currentBetAmount: 200 };
      const me = { seatPosition: 3, userId: 'u', status: 'ACTIVE' as const, chipCount: 2000, currentBetAmount: 0 };
      // Flop: 400 in the pot from pre-flop, seat 2 has bet 200, action on seat 3.
      const facingBet = tableState({
        phase: 'FLOP_BETTING',
        pots: [{ amount: 400, seatPositions: [2, 3] }],
        currentBet: 200,
        callAmount: 200,
        minimumRaise: 200,
        actionPosition: 3,
        seatSummaries: new Map([[2, bettor], [3, me]]),
      });

      it('totalPot is the pots plus the bets on the felt', () => {
        setInputs(fixture, cmp, facingBet, 2000, 3);
        expect(cmp.totalPot).toBe(600);
      });

      it('Pot raises by the pot as it stands after calling', () => {
        // Call 200 -> pot is 800; raise by 800 on top of the 200 bet -> raise to 1000.
        setInputs(fixture, cmp, facingBet, 2000, 3);
        cmp.setFullPot();
        expect(emitted).toEqual([{ type: 'raise', amount: 1000 }]);
      });

      it('½ Pot raises by half the pot as it stands after calling', () => {
        setInputs(fixture, cmp, facingBet, 2000, 3);
        cmp.setHalfPot();
        expect(emitted).toEqual([{ type: 'raise', amount: 600 }]);
      });

      it('counts the blinds pre-flop, including this seat\'s own', () => {
        // Blinds 25/50, no pot yet. Big blind (seat 3) has the option: pot is 100 after
        // the small blind completed. Pot raise = 50 + 100 = raise to 150.
        const preflop = tableState({
          currentBet: 50,
          callAmount: 0,
          minimumRaise: 50,
          actionPosition: 3,
          seatSummaries: new Map([
            [2, { ...bettor, currentBetAmount: 50 }],
            [3, { ...me, currentBetAmount: 50 }],
          ]),
        });
        setInputs(fixture, cmp, preflop, 950, 3);
        cmp.setFullPot();
        expect(emitted).toEqual([{ type: 'raise', amount: 150 }]);
      });
    });

    it('All in raises to the whole stack', () => {
      const ts = tableState({ currentBet: 50, callAmount: 25, minimumRaise: 100, actionPosition: 2 });
      setInputs(fixture, cmp, ts, 750, 2);
      cmp.setMax();
      expect(emitted).toEqual([{ type: 'raise', amount: 750 }]);
    });

    it('sends nothing when it is not this seat\'s turn or a raise is not possible', () => {
      const notMine = tableState({ currentBet: 50, callAmount: 50, actionPosition: 2 });
      setInputs(fixture, cmp, notMine, 1000, 3);
      cmp.setMax();

      const cannotRaise = tableState({ currentBet: 200, callAmount: 200, actionPosition: 3 });
      setInputs(fixture, cmp, cannotRaise, 200, 3);
      cmp.setMin();
      expect(emitted).toEqual([]);
    });

    it('the arrows only adjust the amount', () => {
      const ts = tableState({ currentBet: 50, callAmount: 0, actionPosition: 3 });
      setInputs(fixture, cmp, ts, 1000, 3);
      cmp.bumpBet(1);
      expect(cmp.betAmount).toBe(150);
      expect(emitted).toEqual([]);
    });
  });

  describe('raise sizing', () => {
    it('facing a bet, the box starts at the level to call and cannot be sent as a raise', () => {
      // BB has posted 50; UTG is first to act facing currentBet=50, minimumRaise=50.
      const ts = tableState({
        smallBlindAmount: 25,
        bigBlindAmount: 50,
        currentBet: 50,
        callAmount: 50,
        minimumRaise: 50,
        actionPosition: 4,
      });
      setInputs(fixture, cmp, ts, 1000, 4);
      expect(cmp.betAmount).toBe(50);
      expect(cmp.betText).toBe('0.50');
      expect(cmp.isRaiseSized).toBe(false);
      cmp.submitBet();
      expect(emitted).toEqual([]);

      // One arrow click reaches the minimum raise, which can be sent.
      cmp.bumpBet(1);
      expect(cmp.betAmount).toBe(100);
      cmp.submitBet();
      expect(emitted).toEqual([{ type: 'raise', amount: 100 }]);
    });

    it('keeps the call level in the box across table updates during the turn', () => {
      const ts = tableState({ currentBet: 200, callAmount: 200, minimumRaise: 100, actionPosition: 3 });
      setInputs(fixture, cmp, ts, 1000, 3);
      const ts2 = { ...ts };
      cmp.tableState = ts2;
      cmp.ngOnChanges({ tableState: new SimpleChange(ts, ts2, false) });
      expect(cmp.betAmount).toBe(200);
    });

    it('with no bet open, the box starts at one big blind', () => {
      const ts = tableState({ phase: 'FLOP_BETTING', currentBet: 0, callAmount: 0, actionPosition: 3 });
      setInputs(fixture, cmp, ts, 1000, 3);
      expect(cmp.betAmount).toBe(50);
      expect(cmp.isRaiseSized).toBe(true);
    });

    it('with the option to check an open bet (big blind), the box starts at the minimum raise', () => {
      const ts = tableState({ currentBet: 50, callAmount: 0, minimumRaise: 50, actionPosition: 3 });
      setInputs(fixture, cmp, ts, 1000, 3);
      expect(cmp.betAmount).toBe(100);
    });

    it('minimum raise-to is currentBet + minimumRaise', () => {
      const ts = tableState({
        currentBet: 200,
        callAmount: 200,
        minimumRaise: 100,
        actionPosition: 3,
      });
      setInputs(fixture, cmp, ts, 1000, 3);
      expect(cmp.minBet).toBe(300);
      expect(cmp.betAmount).toBe(200);
    });

    it('max raise-to includes chips already committed this round (BB all-in)', () => {
      // Big blind seat (3) has 50 already on the felt and 950 behind. All-in raise-to = 1000.
      const ts = tableState({
        currentBet: 50,
        callAmount: 0,
        minimumRaise: 50,
        actionPosition: 3,
        seatSummaries: new Map([
          [3, { seatPosition: 3, userId: 'u', status: 'ACTIVE' as const, chipCount: 950, currentBetAmount: 50 }],
        ]),
      });
      setInputs(fixture, cmp, ts, 950, 3);
      expect(cmp.maxBet).toBe(1000);
      cmp.setMax();
      expect(emitted).toEqual([{ type: 'raise', amount: 1000 }]);
    });

    it('collapses min raise to all-in when the player cannot make the min raise', () => {
      // Min legal raise-to would be 50 + 200 = 250; player only has 150 behind and nothing in.
      const ts = tableState({
        currentBet: 50,
        callAmount: 50,
        minimumRaise: 200,
        actionPosition: 3,
      });
      setInputs(fixture, cmp, ts, 150, 3);
      expect(cmp.maxBet).toBe(150);
      expect(cmp.minBet).toBe(150);
      expect(cmp.betAmount).toBe(50);
      cmp.bumpBet(1);
      expect(cmp.betAmount).toBe(150);
    });

    it('resets the box to the call level when action transitions to this seat', () => {
      const tsOther = tableState({
        currentBet: 50,
        callAmount: 50,
        minimumRaise: 50,
        actionPosition: 2, // someone else acts
      });
      setInputs(fixture, cmp, tsOther, 1000, 3);

      cmp.betAmount = 777;
      const tsMine = tableState({
        currentBet: 50,
        callAmount: 50,
        minimumRaise: 50,
        actionPosition: 3,
      });
      cmp.tableState = tsMine;
      cmp.ngOnChanges({
        tableState: new SimpleChange(tsOther, tsMine, false),
      });
      expect(cmp.betAmount).toBe(50);
    });

    it("preserves the user's bet adjustment across event ticks during this seat's turn", () => {
      const tsMine = tableState({
        currentBet: 50,
        callAmount: 50,
        minimumRaise: 50,
        actionPosition: 3,
      });
      setInputs(fixture, cmp, tsMine, 1000, 3);
      cmp.betAmount = 250; // user adjusted

      const tsMine2 = tableState({
        currentBet: 50,
        callAmount: 50,
        minimumRaise: 50,
        actionPosition: 3,
      });
      cmp.tableState = tsMine2;
      cmp.ngOnChanges({
        tableState: new SimpleChange(tsMine, tsMine2, false),
      });
      expect(cmp.betAmount).toBe(250);
    });
  });

  describe('short stack vs current bet', () => {
    it('caps the call amount to the player stack when chips < callAmount', () => {
      const ts = tableState({ currentBet: 200, callAmount: 200, minimumRaise: 50, actionPosition: 3 });
      setInputs(fixture, cmp, ts, 75, 3);
      expect(cmp.effectiveCallAmount).toBe(75);
      cmp.checkOrCall();
      expect(emitted).toEqual([{ type: 'call', amount: 75 }]);
    });

    it('emits the full call amount when the player can cover it', () => {
      const ts = tableState({ currentBet: 200, callAmount: 200, minimumRaise: 50, actionPosition: 3 });
      setInputs(fixture, cmp, ts, 1000, 3);
      cmp.checkOrCall();
      expect(emitted).toEqual([{ type: 'call', amount: 200 }]);
    });

    it('disables the bet/raise button when chips do not exceed the call amount', () => {
      // Player has exactly the call amount — calling goes all-in, raising is impossible.
      const ts = tableState({ currentBet: 200, callAmount: 200, minimumRaise: 50, actionPosition: 3 });
      setInputs(fixture, cmp, ts, 200, 3);
      expect(cmp.canSubmitBet).toBe(false);

      // Even less — still can't raise.
      setInputs(fixture, cmp, ts, 75, 3);
      expect(cmp.canSubmitBet).toBe(false);
    });

    it('allows raising when the player has at least one chip beyond the call', () => {
      const ts = tableState({ currentBet: 200, callAmount: 200, minimumRaise: 50, actionPosition: 3 });
      setInputs(fixture, cmp, ts, 201, 3);
      expect(cmp.canSubmitBet).toBe(true);
    });

    it('allows betting whenever the player has any chips and no bet is open', () => {
      const ts = tableState({
        phase: 'FLOP_BETTING',
        currentBet: 0,
        callAmount: 0,
        minimumRaise: 50,
        actionPosition: 3,
      });
      setInputs(fixture, cmp, ts, 1, 3);
      expect(cmp.canSubmitBet).toBe(true);

      setInputs(fixture, cmp, ts, 0, 3);
      expect(cmp.canSubmitBet).toBe(false);
    });
  });

  describe('arrow step', () => {
    const ts = tableState({ smallBlindAmount: 25, bigBlindAmount: 50, currentBet: 50, minimumRaise: 50 });

    it('moves the bet by one big blind by default', () => {
      setInputs(fixture, cmp, ts, 1000, 3);
      expect(cmp.stepCents).toBe(50);
      cmp.bumpBet(1);
      expect(cmp.betAmount).toBe(150);
      expect(cmp.betText).toBe('1.50');
    });

    it('never steps outside the legal range', () => {
      setInputs(fixture, cmp, ts, 120, 3);
      cmp.bumpBet(-1);
      expect(cmp.betAmount).toBe(100);
      cmp.bumpBet(1);
      expect(cmp.betAmount).toBe(120);
    });

    it('uses the small blind or a custom amount when chosen, and remembers it', () => {
      setInputs(fixture, cmp, ts, 1000, 3);
      cmp.setStepUnit('SB');
      expect(cmp.stepCents).toBe(25);

      // Default custom step is $1.00 = 4 small blinds; each arrow click is one small blind.
      cmp.bumpCustomStep(1);
      expect(cmp.settings.stepUnit).toBe('CUSTOM');
      expect(cmp.stepCents).toBe(125);

      const cmp2 = TestBed.createComponent(ActionPanelComponent).componentInstance;
      expect(cmp2.settings.stepUnit).toBe('CUSTOM');
      expect(cmp2.settings.customStepCents).toBe(125);
    });

    it('keeps the custom step to whole small blinds, and never below one', () => {
      setInputs(fixture, cmp, ts, 1000, 3);
      cmp.setStepUnit('CUSTOM');
      for (let i = 0; i < 10; i++) cmp.bumpCustomStep(-1);
      expect(cmp.stepCents).toBe(25);
    });

    it('snaps a custom step saved before (e.g. $1.06) to the nearest small blind', () => {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ stepUnit: 'CUSTOM', customStepCents: 106 }));
      TestBed.resetTestingModule();
      const fixture2 = TestBed.createComponent(ActionPanelComponent);
      setInputs(fixture2, fixture2.componentInstance, ts, 1000, 3);
      expect(fixture2.componentInstance.stepCents).toBe(100);
    });

    it('shows the custom step in the chosen unit', () => {
      setInputs(fixture, cmp, ts, 1000, 3);
      cmp.setStepUnit('CUSTOM');
      cmp.setDisplay('BB');
      expect(cmp.fmtFull(cmp.customStepCents)).toBe('2 BB');
    });

    it('carries over a step unit saved by the older panel', () => {
      localStorage.setItem(STEP_UNIT_STORAGE_KEY, 'SB');
      TestBed.resetTestingModule(); // a fresh app start: settings are read from storage again
      const cmp2 = TestBed.createComponent(ActionPanelComponent).componentInstance;
      expect(cmp2.settings.stepUnit).toBe('SB');
    });
  });

  describe('bet box', () => {
    const ts = tableState({ smallBlindAmount: 25, bigBlindAmount: 50, currentBet: 50, minimumRaise: 50 });

    function type(text: string): HTMLInputElement {
      const box = document.createElement('input');
      box.value = text;
      cmp.onBetInput(box);
      return box;
    }

    it('shows the default bet in dollars with two decimals', () => {
      setInputs(fixture, cmp, ts, 1000, 3);
      expect(cmp.betText).toBe('1.00');
    });

    it('reads typed dollars as cents and formats them on blur', () => {
      setInputs(fixture, cmp, ts, 1000, 3);
      const box = type('2.5');
      expect(cmp.betAmount).toBe(250);
      expect(box.value).toBe('2.5');
      cmp.onBetBlur(box);
      expect(box.value).toBe('2.50');
    });

    it('strips anything that is not part of a dollar amount', () => {
      setInputs(fixture, cmp, ts, 1000, 3);
      expect(type('$3.759x').value).toBe('3.75');
      expect(cmp.betAmount).toBe(375);
    });

    it('keeps the amount to send legal while typing, and snaps the text on blur', () => {
      setInputs(fixture, cmp, ts, 1000, 3);
      const box = type('5000');
      expect(cmp.betAmount).toBe(1000);
      cmp.onBetBlur(box);
      expect(box.value).toBe('10.00');

      type('');
      expect(cmp.betAmount).toBe(100);
    });

    it('does not overwrite what is being typed when a table update arrives', () => {
      setInputs(fixture, cmp, ts, 1000, 3);
      type('2.');
      const ts2 = { ...ts };
      cmp.tableState = ts2;
      cmp.ngOnChanges({ tableState: new SimpleChange(ts, ts2, false) });
      expect(cmp.betText).toBe('2.');
      expect(cmp.betAmount).toBe(200);
    });

    it('is typed in big blinds when amounts are shown in big blinds', () => {
      setInputs(fixture, cmp, ts, 1000, 3);
      cmp.setDisplay('BB');
      expect(cmp.betText).toBe('2');
      type('3.5');
      expect(cmp.betAmount).toBe(175);
      expect(cmp.fmt(175)).toBe('3.5 BB');
    });

    it('shows only big blinds, with no dollars alongside, in big-blind mode', () => {
      setInputs(fixture, cmp, { ...ts, callAmount: 50 }, 1000, 3);
      cmp.setDisplay('BB');
      expect(cmp.fmtSub(175)).toBe('');
      expect(cmp.fmtFull(175)).toBe('3.5 BB');
      fixture.detectChanges();
      const text = (fixture.nativeElement as HTMLElement).querySelector('.flex.flex-col')!.textContent ?? '';
      expect(text).toContain('Call 1 BB');
      expect(text).not.toContain('$');
    });

    it('shows only dollars in dollars mode', () => {
      setInputs(fixture, cmp, { ...ts, callAmount: 50 }, 1000, 3);
      cmp.setDisplay('DOLLARS');
      fixture.detectChanges();
      const text = (fixture.nativeElement as HTMLElement).querySelector('.flex.flex-col')!.textContent ?? '';
      expect(text).toContain('Call $0.50');
      expect(text).not.toContain('BB');
    });

    it('keeps a second panel on the page in step with the setting', () => {
      const other = TestBed.createComponent(ActionPanelComponent).componentInstance;
      cmp.setDisplay('BB');
      expect(other.settings.display).toBe('BB');
      expect(other.betInBlinds).toBe(true);
    });

    it('shows big blinds beside dollars in "both" mode', () => {
      setInputs(fixture, cmp, ts, 1000, 3);
      cmp.setDisplay('BOTH');
      expect(cmp.fmt(250)).toBe('$2.50');
      expect(cmp.fmtSub(250)).toBe('5 BB');
      fixture.detectChanges();
      const raise: HTMLElement = fixture.nativeElement.querySelector('.action-btn--raise');
      expect(raise.textContent?.replace(/\s+/g, ' ').trim()).toBe('Raise To $1.00 (2 BB)');
    });
  });

  describe('add-on button', () => {
    const ts = tableState({ actionPosition: 1 });
    const button = (): HTMLButtonElement | null =>
      (fixture.nativeElement as HTMLElement).querySelector('.panel-settings__add-on');

    it('sits beside the settings for a seated player with chips, and asks for an add-on', () => {
      setInputs(fixture, cmp, ts, 1000, 3);
      const asked = jest.fn();
      cmp.addOn.subscribe(asked);
      expect(button()!.title).toBe('Add-on');
      button()!.click();
      expect(asked).toHaveBeenCalledTimes(1);
    });

    it('is disabled at the maximum buy-in', () => {
      cmp.maxBuyIn = 1000;
      setInputs(fixture, cmp, ts, 1000, 3);
      expect(button()!.disabled).toBe(true);
      expect(button()!.title).toContain('maximum buy-in');
    });

    it('is not shown to a spectator or to a player with no chips', () => {
      setInputs(fixture, cmp, ts, 0, 3);
      expect(button()).toBeNull();
    });
  });

  describe('chat box', () => {
    let sent: string[];
    let box: HTMLInputElement;
    let form: HTMLFormElement;

    beforeEach(() => {
      sent = [];
      cmp.sendChat.subscribe((m) => sent.push(m));
      // Not this seat's turn: chat must work anyway.
      setInputs(fixture, cmp, tableState({ actionPosition: 2 }), 1000, 3);
      fixture.detectChanges();
      box = fixture.nativeElement.querySelector('.panel-chat__input');
      form = fixture.nativeElement.querySelector('.panel-chat');
    });

    it('sends the trimmed text and empties the box, also when it is not the player\'s turn', () => {
      expect(cmp.isMyTurn).toBe(false);
      box.value = '  nice hand ';
      form.dispatchEvent(new Event('submit', { cancelable: true }));
      expect(sent).toEqual(['nice hand']);
      expect(box.value).toBe('');
      expect(emitted).toEqual([]);
    });

    it('sends nothing when the box is blank', () => {
      box.value = '   ';
      form.dispatchEvent(new Event('submit', { cancelable: true }));
      expect(sent).toEqual([]);
    });
  });
});
