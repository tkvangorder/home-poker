import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

import { ActionPanelSettings, loadSettings, saveSettings } from './action-panel/bet-format';

/**
 * The player's table settings (bet step, and whether amounts show in dollars,
 * big blinds or both). One copy for the whole app, so the action panel and the
 * table always show amounts the same way. Saved to local storage.
 */
@Injectable({ providedIn: 'root' })
export class TableSettingsService {
  readonly settings$ = new BehaviorSubject<ActionPanelSettings>(loadSettings());

  get settings(): ActionPanelSettings {
    return this.settings$.value;
  }

  update(change: Partial<ActionPanelSettings>): void {
    const next = { ...this.settings$.value, ...change };
    saveSettings(next);
    this.settings$.next(next);
  }
}
