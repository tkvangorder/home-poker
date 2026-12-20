import type { LogEntry } from './reducer'

/** How many chat messages show over the table at once. */
export const HINT_LIMIT = 3
/** How long one stays, in milliseconds. The fade at the end is part of it. */
export const HINT_LIFE = 6000

/** A chat message shown briefly over the table, so it is seen without opening the chat. */
export interface ChatHint {
  id: number
  senderId: string
  text: string
  /** When it goes, as a `Date.now()` time. */
  expires: number
}

/** The hints still within their time. */
export function liveHints(hints: ChatHint[], now: number): ChatHint[] {
  const live = hints.filter((h) => h.expires > now)
  return live.length === hints.length ? hints : live
}

/**
 * The hints after new chat arrives: expired ones go, the new ones join at the end,
 * and only the newest few stay, so a busy chat pushes the oldest out early.
 */
export function addHints(hints: ChatHint[], arrived: LogEntry[], now: number): ChatHint[] {
  const added = arrived
    .filter((e) => e.kind === 'chat')
    .map((e) => ({ id: e.id, senderId: e.senderId ?? '', text: e.text, expires: now + HINT_LIFE }))
  return [...liveHints(hints, now), ...added].slice(-HINT_LIMIT)
}
