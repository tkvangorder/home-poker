import {
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  inject,
} from '@angular/core';

import { MAX_CHAT_MESSAGE_LENGTH, PlayerAction } from '../../game/game-commands';
import { TableState } from '../../game/game-state.service';
import { TableSettingsService } from '../table-settings.service';
import {
  ActionPanelSettings,
  AmountDisplay,
  StepUnit,
  formatAmount,
  formatPrimary,
  formatSecondary,
  parseAmountInput,
  sanitizeAmountInput,
  snapToSmallBlind,
  toAmountInput,
} from './bet-format';

@Component({
  selector: 'app-action-panel',
  standalone: true,
  imports: [],
  templateUrl: './action-panel.component.html',
  styleUrl: './action-panel.component.css',
})
export class ActionPanelComponent implements OnChanges, OnDestroy {
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly tableSettings = inject(TableSettingsService);

  @Input() tableState: TableState | null = null;
  @Input() playerChipCount: number = 0;
  @Input() seatPosition: number | null = null;

  /** Most chips a player may hold from buy-ins, in cents. 0 while unknown. */
  @Input() maxBuyIn: number = 0;

  @Output() playerAction = new EventEmitter<PlayerAction>();
  /** The player asked to add chips to their stack (the "$" beside the settings). */
  @Output() addOn = new EventEmitter<void>();
  /** What the player typed in the chat box to say to the game, trimmed and not empty. */
  @Output() sendChat = new EventEmitter<string>();

  readonly maxChatLength = MAX_CHAT_MESSAGE_LENGTH;

  /** The bet/raise-to amount that the Bet/Raise button will send, in cents. Always legal. */
  betAmount: number = 0;
  minBet: number = 0;
  maxBet: number = 0;

  /** What the bet box shows. Follows `betAmount`, except while the player is typing in it. */
  betText: string = '';
  private editingBet = false;

  /** Shared with the table (and any other action panel on the page) through `TableSettingsService`. */
  settings: ActionPanelSettings = this.tableSettings.settings;
  settingsOpen = false;
  private readonly settingsSubscription = this.tableSettings.settings$.subscribe((settings) => {
    const displayChanged = settings.display !== this.settings.display;
    this.settings = settings;
    if (displayChanged) {
      this.editingBet = false;
      this.syncBetText();
    }
  });

  readonly stepChoices: StepUnit[] = ['SB', 'BB', 'CUSTOM'];
  readonly displayChoices: Array<{ value: AmountDisplay; label: string }> = [
    { value: 'DOLLARS', label: 'Dollars' },
    { value: 'BB', label: 'Big blinds' },
    { value: 'BOTH', label: 'Both' },
  ];

  /**
   * The action clock for the current turn: zero or one entry, keyed by deadline
   * so the template builds a fresh countdown bar (restarting its CSS animation)
   * every time a new deadline arrives.
   */
  clocks: Array<{ key: string; ms: number }> = [];

  get isMyTurn(): boolean {
    return (
      this.tableState != null &&
      this.seatPosition != null &&
      this.tableState.actionPosition === this.seatPosition
    );
  }

  /** True when this seat owes chips to match the current bet. False when the seat has already
   *  matched (e.g. BB after SB calls) — in that case Check is the correct action. */
  get hasBetToCall(): boolean {
    return this.callAmount > 0;
  }

  get callAmount(): number {
    return this.tableState?.callAmount ?? 0;
  }

  /** Chips the player will actually spend to call — capped to their stack so a short stack
   *  goes all-in instead of trying to commit more chips than they have. */
  get effectiveCallAmount(): number {
    return Math.min(this.callAmount, this.playerChipCount);
  }

  /** True when the player has enough chips to make a legal bet/raise (even an undersized
   *  all-in shove). When facing a bet, they need at least 1 chip beyond the call; when no
   *  bet is open, any chips at all suffice. */
  get canSubmitBet(): boolean {
    if (this.hasOpenBet) {
      return this.playerChipCount > this.callAmount;
    }
    return this.playerChipCount > 0;
  }

  /** True when there is an outstanding bet on the table (open or matched). Discriminates
   *  Raise from Bet — independent of whether *this* seat still owes chips. */
  get hasOpenBet(): boolean {
    return (this.tableState?.currentBet ?? 0) > 0;
  }

  /** The add-on is for a seated player who still has chips; a player with none gets the buy-in dialog. */
  get showAddOn(): boolean {
    return this.seatPosition != null && this.playerChipCount > 0;
  }

  /** True when the stack is already at the most a player may buy in for. */
  get addOnFull(): boolean {
    return this.maxBuyIn > 0 && this.playerChipCount >= this.maxBuyIn;
  }

  /** What the status line says while it is someone else's move. */
  get waitingText(): string {
    if (this.seatPosition == null) return 'Watching this table';
    if (this.tableState?.rebuy) return 'Hand on hold for rebuys';
    return this.tableState?.actionPosition != null ? 'Waiting for your turn' : 'Waiting for the next deal';
  }

  /** Everything in the middle: the pots from earlier streets plus every bet made on this
   *  street (the pots alone do not include those until the betting round ends). */
  get totalPot(): number {
    const ts = this.tableState;
    if (!ts) return 0;
    let total = (ts.pots ?? []).reduce((sum, p) => sum + p.amount, 0);
    for (const seat of ts.seatSummaries.values()) total += seat.currentBetAmount;
    return total;
  }

  /**
   * The bet/raise-to amount for a bet of `fraction` of the pot. Facing a bet this is the
   * usual pot-raise sizing: call first, then raise by that fraction of the pot as it stands
   * after the call. With nothing to call it is simply that fraction of the pot.
   */
  potSizedBet(fraction: number): number {
    const potAfterCall = this.totalPot + this.effectiveCallAmount;
    return (this.tableState?.currentBet ?? 0) + Math.floor(potAfterCall * fraction);
  }

  ngOnDestroy(): void {
    this.settingsSubscription.unsubscribe();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['tableState'] || changes['playerChipCount']) {
      const prevTs = changes['tableState']?.previousValue as TableState | null | undefined;
      const wasMyTurn = prevTs?.actionPosition === this.seatPosition;
      this.recalculateBetRange();
      this.refreshClock();
      if (this.isMyTurn && !wasMyTurn) {
        this.betAmount = this.defaultBetAmount;
      }
      if (!this.editingBet) this.syncBetText();
    }
  }

  fold(): void {
    this.playerAction.emit({ type: 'fold' });
  }

  checkOrCall(): void {
    if (this.hasBetToCall) {
      this.playerAction.emit({ type: 'call', amount: this.effectiveCallAmount });
    } else {
      this.playerAction.emit({ type: 'check' });
    }
  }

  /** False while the bet box still holds the call level it starts at when facing a bet:
   *  that is the Call button's job, and a raise has to be at least `minBet`. */
  get isRaiseSized(): boolean {
    return this.betAmount >= this.minBet;
  }

  submitBet(): void {
    if (!this.isRaiseSized) return;
    if (this.hasOpenBet) {
      this.playerAction.emit({ type: 'raise', amount: this.betAmount });
    } else {
      this.playerAction.emit({ type: 'bet', amount: this.betAmount });
    }
  }

  // The preset buttons place the bet straight away: one click, no second "Bet" click.
  // Only the arrows and the bet box adjust the amount without sending it.

  setMin(): void {
    this.betPreset(this.minBet);
  }

  setHalfPot(): void {
    this.betPreset(this.potSizedBet(0.5));
  }

  setFullPot(): void {
    this.betPreset(this.potSizedBet(1));
  }

  setMax(): void {
    this.betPreset(this.maxBet);
  }

  /** One click of an arrow: move the bet by the step chosen in settings. */
  bumpBet(direction: 1 | -1): void {
    this.setBet(this.betAmount + direction * this.stepCents);
  }

  /** What one arrow click is worth, in cents. */
  get stepCents(): number {
    const ts = this.tableState;
    switch (this.settings.stepUnit) {
      case 'SB':
        return ts?.smallBlindAmount || 1;
      case 'CUSTOM':
        return this.customStepCents;
      default:
        return ts?.bigBlindAmount || 1;
    }
  }

  private get smallBlind(): number {
    return this.tableState?.smallBlindAmount || 1;
  }

  /** The custom step: always a whole number of this table's small blinds, at least one. */
  get customStepCents(): number {
    return snapToSmallBlind(this.settings.customStepCents, this.smallBlind);
  }

  /** The two arrows beside the custom step: one small blind more or less. */
  bumpCustomStep(direction: 1 | -1): void {
    const next = snapToSmallBlind(this.customStepCents + direction * this.smallBlind, this.smallBlind);
    this.updateSettings({ stepUnit: 'CUSTOM', customStepCents: next });
  }

  get bigBlind(): number {
    return this.tableState?.bigBlindAmount || 1;
  }

  /** True when the bet box is typed in big blinds rather than dollars. */
  get betInBlinds(): boolean {
    return this.settings.display === 'BB';
  }

  /** What "1" typed in the bet box is worth, in cents. */
  private get betUnitCents(): number {
    return this.betInBlinds ? this.bigBlind : 100;
  }

  // ----- bet box -----

  onBetFocus(input: HTMLInputElement): void {
    this.editingBet = true;
    input.select();
  }

  /** Each keystroke: tidy the text, and keep the amount to send legal while the player types. */
  onBetInput(input: HTMLInputElement): void {
    this.editingBet = true;
    this.betText = sanitizeAmountInput(input.value);
    input.value = this.betText;
    this.betAmount = this.clampBet(parseAmountInput(this.betText, this.betUnitCents) ?? this.minBet);
  }

  /** Leaving the box: show the amount that will actually be sent, fully formatted. */
  onBetBlur(input: HTMLInputElement): void {
    this.editingBet = false;
    this.syncBetText();
    input.value = this.betText;
  }

  onBetKeydown(event: KeyboardEvent, input: HTMLInputElement): void {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      this.bumpBet(event.key === 'ArrowUp' ? 1 : -1);
      input.value = this.betText;
    } else if (event.key === 'Enter') {
      input.blur();
    }
  }

  // ----- amounts -----

  /** An amount as the player chose to see it: "$12.50" or "25 BB". */
  fmt(cents: number): string {
    return formatPrimary(cents, this.bigBlind, this.settings.display);
  }

  /** Big blinds shown small beside the dollars. Only in "both" mode; otherwise empty. */
  fmtSub(cents: number): string {
    return formatSecondary(cents, this.bigBlind, this.settings.display);
  }

  /** The whole amount on one line, for notes and tooltips: "$12.50", "25 BB" or "$12.50 (25 BB)". */
  fmtFull(cents: number): string {
    return formatAmount(cents, this.bigBlind, this.settings.display);
  }

  // ----- settings -----

  toggleSettings(): void {
    this.settingsOpen = !this.settingsOpen;
  }

  stepLabel(unit: StepUnit): string {
    if (unit === 'SB') return 'Small blind';
    if (unit === 'BB') return 'Big blind';
    return 'Custom';
  }

  setStepUnit(unit: StepUnit): void {
    this.updateSettings({ stepUnit: unit });
  }

  setShowAntics(showAntics: boolean): void {
    this.updateSettings({ showAntics });
  }

  setDisplay(display: AmountDisplay): void {
    this.updateSettings({ display });
  }

  /** Send what is in the chat box, and empty it for the next message. Works on any turn. */
  sendChatFrom(input: HTMLInputElement, event?: Event): void {
    event?.preventDefault();
    const message = input.value.trim();
    if (!message) return;
    this.sendChat.emit(message);
    input.value = '';
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: Event): void {
    if (!this.settingsOpen) return;
    const anchor = this.host.nativeElement.querySelector('.panel-settings');
    if (!anchor || !anchor.contains(event.target as Node)) this.settingsOpen = false;
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.settingsOpen = false;
  }

  private updateSettings(change: Partial<ActionPanelSettings>): void {
    this.tableSettings.update(change);
  }

  private betPreset(cents: number): void {
    if (!this.isMyTurn || !this.canSubmitBet) return;
    this.setBet(cents);
    this.submitBet();
  }

  private setBet(cents: number): void {
    this.betAmount = this.clampBet(cents);
    this.editingBet = false;
    this.syncBetText();
  }

  private syncBetText(): void {
    this.betText = toAmountInput(this.betAmount, this.betUnitCents);
  }

  private refreshClock(): void {
    const deadline = this.isMyTurn ? this.tableState?.actionDeadline ?? null : null;
    if (!deadline) {
      if (this.clocks.length) this.clocks = [];
      return;
    }
    if (this.clocks[0]?.key === deadline) return;
    const ms = Date.parse(deadline) - Date.now();
    this.clocks = Number.isFinite(ms) && ms > 0 ? [{ key: deadline, ms }] : [];
  }

  private recalculateBetRange(): void {
    const ts = this.tableState;
    if (!ts) return;

    // The wire-level bet/raise amount is the total "to" level for this round, not the increment.
    // For a raise this means `currentBet + minimumRaise`; the player's chip cost is whatever
    // they haven't already committed this round (their seat's currentBetAmount). The all-in
    // ceiling is therefore stack + chips already on the felt.
    const mySeatCommitted = this.mySeatCurrentBetAmount;
    if (this.hasOpenBet) {
      const minRaiseIncrement = ts.minimumRaise || ts.bigBlindAmount || 1;
      this.minBet = ts.currentBet + minRaiseIncrement;
    } else {
      this.minBet = ts.bigBlindAmount || 1;
    }

    this.maxBet = this.playerChipCount + mySeatCommitted;
    this.minBet = Math.min(this.minBet, this.maxBet);
    // The call level is the one value below the minimum raise that the box may hold: it is
    // where the box starts when facing a bet, and it must survive later table updates.
    if (this.betAmount !== this.callLevel) {
      this.betAmount = this.clampBet(this.betAmount || this.defaultBetAmount);
    }
  }

  /** What the bet box shows when the action arrives: the level to call when facing a bet,
   *  otherwise the smallest legal bet (one big blind when nothing is open). */
  private get defaultBetAmount(): number {
    return this.callLevel ?? this.minBet;
  }

  /** The bet level this seat has to match, in the same "to" terms as a raise; capped to the
   *  stack. Null when there is nothing to call. */
  private get callLevel(): number | null {
    if (!this.hasBetToCall) return null;
    return Math.min(this.tableState?.currentBet ?? 0, this.maxBet);
  }

  private get mySeatCurrentBetAmount(): number {
    if (this.seatPosition == null) return 0;
    return this.tableState?.seatSummaries.get(this.seatPosition)?.currentBetAmount ?? 0;
  }

  private clampBet(value: number): number {
    return Math.max(this.minBet, Math.min(value, this.maxBet));
  }
}
