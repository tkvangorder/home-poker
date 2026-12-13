/**
 * Pure helpers for the action panel: how amounts are shown, how the bet box
 * text is cleaned up and parsed, and the panel's persisted settings.
 * All amounts are in cents.
 */

/** How the panel and the table show money: dollars only, big blinds only, or dollars with blinds alongside. */
export type AmountDisplay = 'DOLLARS' | 'BB' | 'BOTH';
/** What one click of the up/down arrows adds or removes. */
export type StepUnit = 'SB' | 'BB' | 'CUSTOM';

export interface ActionPanelSettings {
  stepUnit: StepUnit;
  /** The step when `stepUnit` is CUSTOM. Used as a whole number of small blinds: see `snapToSmallBlind`. */
  customStepCents: number;
  display: AmountDisplay;
  /** Show emotes and thrown items on the table, and the menu to send them. */
  showAntics: boolean;
}

export const DEFAULT_SETTINGS: ActionPanelSettings = {
  stepUnit: 'BB',
  customStepCents: 100,
  display: 'DOLLARS',
  showAntics: true,
};

export const SETTINGS_STORAGE_KEY = 'pokerActionPanel.settings';
/** The older, single-value setting. Still read so a saved choice carries over. */
export const STEP_UNIT_STORAGE_KEY = 'pokerActionPanel.stepUnit';

/** 1250 -> "$12.50", 125000 -> "$1,250.00" */
export function formatDollars(cents: number): string {
  return '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** 1250 at a 50 big blind -> "25 BB"; 75 -> "1.5 BB". One decimal at most. */
export function formatBlinds(cents: number, bigBlind: number): string {
  return trimZeros((cents / (bigBlind || 1)).toFixed(1)) + ' BB';
}

/** The main way to show an amount under the chosen display. */
export function formatPrimary(cents: number, bigBlind: number, display: AmountDisplay): string {
  return display === 'BB' ? formatBlinds(cents, bigBlind) : formatDollars(cents);
}

/** Big blinds to show small beside the dollars. Only in "both" mode; otherwise empty. */
export function formatSecondary(cents: number, bigBlind: number, display: AmountDisplay): string {
  return display === 'BOTH' ? formatBlinds(cents, bigBlind) : '';
}

/** The whole amount on one line: "$12.50", "25 BB" or "$12.50 (25 BB)". */
export function formatAmount(cents: number, bigBlind: number, display: AmountDisplay): string {
  const primary = formatPrimary(cents, bigBlind, display);
  const secondary = formatSecondary(cents, bigBlind, display);
  return secondary ? `${primary} (${secondary})` : primary;
}

/** An amount as the nearest whole number of small blinds, and never less than one: 106 at a 25 small blind -> 100. */
export function snapToSmallBlind(cents: number, smallBlind: number): number {
  const sb = smallBlind > 0 ? smallBlind : 1;
  return Math.max(1, Math.round(cents / sb)) * sb;
}

/**
 * Cleans text typed into an amount box: digits and one decimal point, at most
 * two decimals, no leading zeros. "007" -> "7", "1.2.3" -> "1.23", ".5" -> "0.5".
 */
export function sanitizeAmountInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const dot = cleaned.indexOf('.');
  if (dot < 0) return cleaned.replace(/^0+(?=\d)/, '');
  const whole = cleaned.slice(0, dot).replace(/^0+(?=\d)/, '') || '0';
  const fraction = cleaned.slice(dot + 1).replace(/\./g, '').slice(0, 2);
  return `${whole}.${fraction}`;
}

/**
 * Text typed into an amount box, as cents. `unitCents` is what "1" is worth:
 * 100 for a dollar box, the big blind for a blinds box. Null when there is no number yet.
 */
export function parseAmountInput(text: string, unitCents: number): number | null {
  const value = parseFloat(text);
  return Number.isFinite(value) ? Math.round(value * unitCents) : null;
}

/** Cents as bet-box text: always two decimals in dollars, trimmed in blinds. */
export function toAmountInput(cents: number, unitCents: number): string {
  const text = (cents / unitCents).toFixed(2);
  return unitCents === 100 ? text : trimZeros(text);
}

export function loadSettings(): ActionPanelSettings {
  try {
    const saved = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (saved) return normalize(JSON.parse(saved));
    const legacy = localStorage.getItem(STEP_UNIT_STORAGE_KEY);
    if (legacy === 'SB' || legacy === 'BB') return { ...DEFAULT_SETTINGS, stepUnit: legacy };
  } catch {
    // unreadable or corrupt storage: fall through to the defaults
  }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(settings: ActionPanelSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore persistence failures (e.g. storage quota, private mode)
  }
}

function normalize(value: Partial<ActionPanelSettings> | null): ActionPanelSettings {
  const step = value?.stepUnit;
  const display = value?.display;
  const custom = value?.customStepCents;
  return {
    stepUnit: step === 'SB' || step === 'BB' || step === 'CUSTOM' ? step : DEFAULT_SETTINGS.stepUnit,
    display: display === 'DOLLARS' || display === 'BB' || display === 'BOTH' ? display : DEFAULT_SETTINGS.display,
    customStepCents:
      typeof custom === 'number' && Number.isFinite(custom) && custom >= 1
        ? Math.round(custom)
        : DEFAULT_SETTINGS.customStepCents,
    showAntics: typeof value?.showAntics === 'boolean' ? value.showAntics : DEFAULT_SETTINGS.showAntics,
  };
}

function trimZeros(text: string): string {
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
}
