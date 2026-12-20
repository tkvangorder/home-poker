import type { CSSProperties } from 'react'
import { cardParts } from '../game/cards'
import type { Motion } from './choreography'

const icons = {
  brush: 'M9 13 18 3Q22 0 21 5L12 16ZM10 14C3 12 7 19 2 20Q11 23 12 16Z',
  Pines: 'M8 4 2 15H14L8 4ZM8 15v6M16 3l6 14h-8M16 17v4',
  Sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  Diamond: 'M12 2 21 12 12 22 3 12ZM12 7l4 5-4 5-4-5Z',
  camera: 'M2 9l3-1 2-4h10l2 4 3 1v10H2z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  back: 'M20 12H4m7-7-7 7 7 7',
  chat: 'M20 15a3 3 0 0 1-3 3h-7l-6 4V6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3z M8 9h8m-8 4h5',
  scores: 'M7 3h10v6a5 5 0 0 1-10 0z M7 5H3q0 7 5 7m9-7h4q0 7-5 7m-4 2v6m-4 1h8',
  sound: 'M3 9h4l5-5v16l-5-5H3z M16 8q4 4 0 8m3-11q7 7 0 14',
  mute: 'M3 9h4l5-5v16l-5-5H3z M16 10l5 5m0-5-5 5',
  close: 'M5 5l14 14M19 5 5 19',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 5 2c-1 1-2 1-2 3m0 3h.01',
  crown: 'M3 6l5 4 4-7 4 7 5-4-2 11H5z M6 21h12',
  key: 'M15 3a6 6 0 1 1-5.2 9L3 18.8V22h3.2l.8-.8V19h2.2l.8-.8V16h2.2l1-1A6 6 0 0 1 15 3z M16.5 7.5h.01',
  chips: 'M12 3c5 0 9 1.5 9 3.5S17 10 12 10 3 8.5 3 6.5 7 3 12 3z M3 6.5v5C3 13.5 7 15 12 15s9-1.5 9-3.5v-5 M3 11.5v5c0 2 4 3.5 9 3.5s9-1.5 9-3.5v-5',
  up: 'M5 15l7-7 7 7',
  collapse: 'M6 5l7 7-7 7 M13 5l7 7-7 7',
  down: 'M5 9l7 7 7-7',
  gear: 'M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21c0-4.5 3.5-7 8-7s8 2.5 8 7',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
} as const

export type IconName = keyof typeof icons

export function Icon({ name }: { name: IconName | string }) {
  const path = (icons as Record<string, string>)[name] ?? icons.crown
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  )
}

/** One of the nine painted portraits, the same for a user wherever they appear. */
export function portraitIndex(userId: string): number {
  let hash = 7
  for (const ch of userId) hash = (hash * 33 + ch.charCodeAt(0)) | 0
  return Math.abs(hash) % 9
}

export function Avatar({ userId, name, picture }: { userId: string; name: string; picture?: string }) {
  if (picture) return <img className="avatar" src={picture} alt="" title={name} />
  const index = portraitIndex(userId)
  return (
    <span
      className="avatar"
      title={name}
      style={{ backgroundPosition: (index % 3) * 50 + '% ' + Math.floor(index / 3) * 50 + '%' }}
    />
  )
}

export interface CardView {
  /** Choreography key, e.g. `s3-0` or `b2`. */
  key: string
  /** Face index 0..51, or null for a face-down card. */
  value: number | null
  motion?: Motion
  dim?: boolean
  win?: boolean
  /** The viewer may press this card (their own hole card, not yet shown to the table). */
  press?: boolean
  /** The viewer's own hole card that the whole table can now see. */
  shown?: boolean
}

/**
 * Cards as accessible DOM. With WebGL on, these are invisible place-holders the 3D
 * scene reads positions (and data attributes) from; without it they are the cards.
 */
export function Cards({
  cards,
  slots = 0,
  className = '',
  onCard,
}: {
  cards: CardView[]
  /** Empty places to draw after the cards (the board's undealt cards). */
  slots?: number
  className?: string
  /** Makes the face cards marked `press` pressable, e.g. to show a hole card. */
  onCard?: (index: number) => void
}) {
  return (
    <div className={'cards ' + className}>
      {cards.map((c, i) => {
        const attributes = {
          'data-order': c.motion?.order,
          'data-motion': c.motion?.motion,
          'data-value': c.value ?? undefined,
        }
        const flags = (c.dim ? ' dim' : '') + (c.win ? ' win' : '') + (c.shown ? ' shown' : '')
        if (c.value == null)
          return (
            <span {...attributes} key={c.key} className={'card back' + flags} aria-label="Face-down card">
              <Icon name="crown" />
            </span>
          )
        const { rank, suit, red, label } = cardParts(c.value)
        const face = (
          <>
            <b>{rank}</b>
            <em>{suit}</em>
            {c.shown && <span className="shownTag">Shown</span>}
          </>
        )
        return onCard && c.press ? (
          <button
            title="Show this card to the table"
            {...attributes}
            key={c.key + '-' + c.value}
            className={'card front' + (red ? ' red' : '') + flags}
            aria-label={label + ', click to show it to the table'}
            onClick={() => onCard(i)}
          >
            {face}
          </button>
        ) : (
          <span
            {...attributes}
            key={c.key + '-' + c.value}
            className={'card front' + (red ? ' red' : '') + flags}
            aria-label={c.shown ? label + ', shown to the table' : label}
          >
            {face}
          </span>
        )
      })}
      {Array.from({ length: slots }, (_, i) => (
        <span key={'slot' + i} className="card slot" aria-label="Undealt" />
      ))}
    </div>
  )
}

/** A short-lived ring that empties as the action clock runs down. */
export function Clock({ deadline }: { deadline: string }) {
  const remaining = Math.max(0, Date.parse(deadline) - Date.now())
  return (
    <svg className="clock" viewBox="0 0 100 100" aria-hidden="true" key={deadline}>
      <circle
        cx="50"
        cy="50"
        r="47"
        pathLength={100}
        style={{ animationDuration: remaining + 'ms' } as CSSProperties}
      />
    </svg>
  )
}
