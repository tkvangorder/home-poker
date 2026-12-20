import { useSyncExternalStore } from 'react'
import type { AmountDisplay } from './money'

/** What one click of the bet arrows adds or removes: a small blind or a big blind. */
export type StepUnit = 'SB' | 'BB'

/** The player's own table settings. Kept in local storage; the server knows nothing of them. */
export interface TableSettings {
  stepUnit: StepUnit
  display: AmountDisplay
}

export const DEFAULT_SETTINGS: TableSettings = { stepUnit: 'BB', display: 'DOLLARS' }

const STORAGE_KEY = 'pokerReact.table'

/** Whatever was saved, made safe to use: unknown or missing values fall back to the defaults. */
export function normalizeSettings(value: unknown): TableSettings {
  const saved = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof TableSettings, unknown>>
  const { stepUnit, display } = saved
  return {
    stepUnit: stepUnit === 'SB' || stepUnit === 'BB' ? stepUnit : DEFAULT_SETTINGS.stepUnit,
    display: display === 'DOLLARS' || display === 'BB' || display === 'BOTH' ? display : DEFAULT_SETTINGS.display,
  }
}

function load(): TableSettings {
  try {
    return normalizeSettings(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'))
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

let current: TableSettings | null = null
const listeners = new Set<() => void>()

function read(): TableSettings {
  return (current ??= load())
}

export function updateTableSettings(change: Partial<TableSettings>) {
  current = normalizeSettings({ ...read(), ...change })
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current))
  } catch {
    // Private mode or a full quota: the setting still holds for this visit.
  }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** One copy for the whole app, so the table and the action bar always show amounts the same way. */
export function useTableSettings(): TableSettings {
  return useSyncExternalStore(subscribe, read)
}
