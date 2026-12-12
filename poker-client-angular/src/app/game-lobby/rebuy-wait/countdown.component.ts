import { Component, Input, OnChanges, OnDestroy, signal } from '@angular/core';
import { secondsLeft } from './rebuy-wait';

/** Seconds remaining until a deadline, e.g. "23s". Counts down on its own and stops at 0. */
@Component({
  selector: 'app-countdown',
  template: `{{ seconds() }}s`,
})
export class CountdownComponent implements OnChanges, OnDestroy {
  /** ISO timestamp to count down to. */
  @Input({ required: true }) deadline!: string;

  readonly seconds = signal(0);
  private timer: ReturnType<typeof setInterval> | null = null;

  ngOnChanges(): void {
    this.update();
    // Checked more often than once a second so the number changes on time.
    this.timer ??= setInterval(() => this.update(), 250);
  }

  ngOnDestroy(): void {
    if (this.timer != null) clearInterval(this.timer);
  }

  private update(): void {
    this.seconds.set(secondsLeft(this.deadline, Date.now()));
  }
}
