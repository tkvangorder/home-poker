import {
  AfterViewInit, Component, ElementRef, EventEmitter, HostListener, Input, OnChanges, Output, SimpleChanges, ViewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LangUtils } from '../../lib/lang.utils';
import { BuyInPrompt } from './buy-in-prompt';
import { CountdownComponent } from '../rebuy-wait/countdown.component';

/** How long the buy-in button stays disabled after a click, so a double-click can't buy in twice. */
const RESUBMIT_GUARD_MS = 2500;

/**
 * The decision every player has to make before they can be dealt in: put chips
 * on the table, or watch. Shown by the lobby when the local player has no chips.
 * Also used, as `add-on`, when a player who still has chips asks to top up.
 */
@Component({
  selector: 'app-buy-in-dialog',
  imports: [FormsModule, CountdownComponent],
  templateUrl: './buy-in-dialog.component.html',
})
export class BuyInDialogComponent implements OnChanges, AfterViewInit {
  /** Why the dialog is open; picks the wording. */
  @Input() reason: Exclude<BuyInPrompt, 'none'> | 'add-on' = 'take-seat';
  /** Most the player may buy in for right now, in cents. 0 while unknown. */
  @Input() maxBuyIn = 0;
  /** True when hands are already being dealt, so a new player waits for the next one. */
  @Input() gameUnderWay = false;
  /**
   * When the table stops holding the next hand for this player's rebuy and gives
   * their seat up (ISO timestamp). Null when nobody is waiting on them.
   */
  @Input() rebuyDeadline: string | null = null;

  /** Dollars the player chose to buy in for. */
  @Output() buyIn = new EventEmitter<number>();
  /** The player chose not to buy in right now (or cancelled an add-on). */
  @Output() watch = new EventEmitter<void>();

  @ViewChild('amountInput') amountInput?: ElementRef<HTMLInputElement>;

  /** Dollars. Starts at the maximum, which is what most players at a home game want. */
  amount: number | null = null;
  submitting = false;
  private amountEdited = false;

  get maxDollars(): number {
    return this.maxBuyIn / 100;
  }

  get title(): string {
    if (this.reason === 'add-on') return 'Add-on';
    return this.reason === 'rebuy' ? 'You’re out of chips' : 'Take a seat';
  }

  get explanation(): string {
    if (this.reason === 'add-on') return 'Add chips to your stack. They are yours to play with straight away.';
    if (this.reason === 'rebuy') {
      return this.rebuyDeadline
        ? 'The table is holding the next hand for you. Buy more chips to be dealt back in.'
        : 'Buy more chips to be dealt back in, or stay and watch.';
    }
    return this.gameUnderWay
      ? 'You need chips to play. Buy in and you’ll be dealt in on the next hand, or just watch.'
      : 'You need chips to play. Buy in to take a seat at the table, or just watch.';
  }

  /** What is wrong with the amount, or null when it can be submitted. */
  get problem(): string | null {
    if (this.amount == null || !Number.isFinite(this.amount) || this.amount <= 0) {
      return this.reason === 'add-on' ? 'Enter how much you want to add.' : 'Enter how much you want to buy in for.';
    }
    if (this.maxBuyIn > 0 && this.amount > this.maxDollars) {
      return `The most you can ${this.reason === 'add-on' ? 'add' : 'buy in for'} is ${this.format(this.maxBuyIn)}.`;
    }
    return null;
  }

  get submitLabel(): string {
    const verb = this.reason === 'add-on' ? 'Add' : 'Buy in for';
    return this.problem ? (this.reason === 'add-on' ? 'Add chips' : 'Buy in') : `${verb} ${this.format(Math.round(this.amount! * 100))}`;
  }

  get cancelLabel(): string {
    return this.reason === 'add-on' ? 'Cancel' : 'Just watch';
  }

  get amountLabel(): string {
    return this.reason === 'add-on' ? 'Amount to add' : 'Buy-in amount';
  }

  ngOnChanges(changes: SimpleChanges): void {
    // The maximum arrives from the server after the dialog may already be open.
    if (changes['maxBuyIn'] && !this.amountEdited && this.maxBuyIn > 0) {
      this.amount = this.maxDollars;
    }
  }

  ngAfterViewInit(): void {
    const el = this.amountInput?.nativeElement;
    el?.focus();
    el?.select();
  }

  onAmountInput(): void {
    this.amountEdited = true;
  }

  /** Set the amount to a share of the maximum, in whole dollars. */
  setShare(share: number): void {
    this.amountEdited = true;
    this.amount = Math.max(1, Math.floor(this.maxDollars * share));
  }

  submit(): void {
    if (this.problem || this.submitting) return;
    this.submitting = true;
    this.buyIn.emit(this.amount!);
    // The dialog closes when the server confirms the chips. If it refuses (the
    // error is toasted), let the player try again.
    setTimeout(() => (this.submitting = false), RESUBMIT_GUARD_MS);
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.watch.emit();
  }

  format(cents: number): string {
    return LangUtils.formatCurrency(cents);
  }
}
