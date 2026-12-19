import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MutableRefObject, type RefObject } from 'react'
import type { GameEvent } from '../api/types'
import type { Note, RoomAudio } from './roomAudio'
import type { EventListener } from '../game/useGame'

/**
 * Emotes and throwables. The server's `Emote` and `ThrowableItem` names are the
 * keys; it may add new ones, which this client ignores until it knows them.
 */
interface Reaction {
  label: string
  icon: string
  sound: Note[]
  targeted?: boolean
  spin?: number
  burst?: string
  burstSize?: number
  color?: string
}

export const catalog: Record<string, Reaction> = {
  NICE_HAND: { label: 'Nice hand', icon: '👏', sound: [[0, 523, 523, 130], [100, 659, 659, 130], [200, 784, 784, 240]] },
  LAUGH: { label: 'Laugh', icon: '😂', sound: [[0, 420, 660, 100], [120, 460, 720, 100], [240, 440, 340, 155]] },
  TILT: { label: 'Tilt', icon: '😤', sound: [[0, 220, 180, 160, 'sawtooth'], [140, 200, 150, 260, 'sawtooth']] },
  SLEEPY: { label: 'Sleepy', icon: '😴', sound: [[0, 392, 330, 420], [380, 330, 262, 560]] },
  OUCH: { label: 'Ouch', icon: '😭', sound: [[0, 540, 370, 190], [170, 355, 170, 350]] },
  SWEATING: { label: 'Sweating', icon: '😅', sound: [[0, 260, 740, 260], [165, 510, 860, 180]] },
  I_SEE_YOU: { label: 'I see you', icon: '🤨', sound: [[0, 330, 330, 150], [115, 494, 494, 170], [220, 660, 660, 260]] },
  SHIP_IT: {
    label: 'Ship it',
    icon: '🚢',
    sound: [[0, 523, 523, 130], [100, 659, 659, 130], [200, 784, 784, 240], [280, 1047, 1047, 300]],
  },
  TOMATO: {
    label: 'Tomato',
    icon: '🍅',
    targeted: true,
    spin: 1,
    burst: '●',
    color: '#ff5a3c',
    sound: [[0, 0, 0, 140], [0, 180, 60, 200, 'triangle'], [90, 0, 0, 120]],
  },
  FISH: {
    label: 'Fish',
    icon: '🐟',
    targeted: true,
    spin: -2,
    burst: '💧',
    color: '#8fd4ff',
    sound: [[0, 0, 0, 120], [60, 740, 345, 125, 'sawtooth'], [210, 820, 380, 165, 'sawtooth']],
  },
  HORSESHOE: {
    label: 'Horseshoe',
    icon: 'horseshoe',
    targeted: true,
    spin: 2,
    burst: '✦',
    color: '#ffcd60',
    sound: [[0, 1245, 1245, 470], [0, 2380, 2380, 270], [115, 960, 960, 380], [115, 1920, 1920, 200]],
  },
  TISSUES: {
    label: 'Tissues',
    icon: 'tissues',
    targeted: true,
    spin: -1,
    burst: '◻',
    color: '#d6faff',
    sound: [[0, 0, 0, 140], [110, 0, 0, 110], [195, 0, 0, 240]],
  },
  CHIP: {
    label: 'Chip',
    icon: 'chip',
    targeted: true,
    spin: 3,
    burst: '✦',
    color: '#ffd76a',
    sound: [[0, 2100, 2100, 160], [70, 1800, 1800, 140], [140, 2300, 2300, 220]],
  },
  BEER: {
    label: 'Beer',
    icon: '🍺',
    targeted: true,
    spin: 0,
    burst: '○',
    burstSize: 80,
    color: '#ffcf4a',
    sound: [[-300, 600, 900, 180], [0, 0, 0, 200], [40, 300, 120, 260, 'triangle']],
  },
  SNOWBALL: {
    label: 'Snowball',
    icon: '❄️',
    targeted: true,
    spin: 2,
    burst: '❄',
    color: '#9bdfff',
    sound: [[0, 0, 0, 130], [0, 330, 65, 160], [105, 1490, 720, 170]],
  },
  ROSE: {
    label: 'Rose',
    icon: '🌹',
    targeted: true,
    spin: -1,
    burst: '♥',
    color: '#ff719d',
    sound: [[0, 587, 587, 380], [75, 740, 740, 380], [150, 880, 880, 450], [225, 1175, 1175, 430]],
  },
}

export function SymbolArt({ item }: { item: string }) {
  const icon = catalog[item]?.icon
  if (icon === 'horseshoe')
    return (
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <path d="M9 7C-11 55 59 55 39 7" stroke="#864513" strokeWidth="12" fill="none" />
        <path d="M9 5C-11 53 59 53 39 5" stroke="#ffbf42" strokeWidth="10" fill="none" />
        <path d="M7 6C-11 55 59 55 41 6" stroke="#fff2a6" strokeWidth="2" fill="none" />
        <path d="M3 6h12M33 6h12" stroke="#fce085" strokeWidth="5" />
        {[
          [6, 16],
          [8, 26],
          [15, 34],
          [33, 34],
          [40, 26],
          [42, 16],
        ].map(([x, y]) => (
          <circle key={x + '-' + y} cx={x} cy={y} r="1.75" fill="#784125" />
        ))}
      </svg>
    )
  if (icon === 'tissues')
    return (
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <path fill="#89e8fa" d="M2 22l12-8 32 5-10 9z" />
        <path fill="#28a8ce" d="M2 22l34 6v16L2 38z" />
        <path fill="#16688f" d="M36 28l10-9v16l-10 9z" />
        <path fill="#126080" d="M11 20l22 4 3-3-21-4z" />
        <path fill="#fff" d="M17 20L13 5l10 2 8-5 6 5-8 15z" />
        <path fill="#d1e9ff" d="M13 5l13 16-9-1zM27 21l4-19 6 5-8 15z" />
        <path fill="white" d="M19 31c-4-5-9 1 0 6 9-5 5-11 0-6" />
      </svg>
    )
  if (icon === 'chip')
    return (
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <circle cx="24" cy="24" r="21" fill="#b3202f" stroke="#5c0d16" strokeWidth="2" />
        {Array.from({ length: 8 }, (_, i) => (
          <rect key={i} x="21" y="3" width="6" height="9" rx="1.5" fill="#fff4dc" transform={`rotate(${i * 45} 24 24)`} />
        ))}
        <circle cx="24" cy="24" r="12" fill="#d8303f" stroke="#fff4dc" strokeWidth="1.5" strokeDasharray="3 2" />
        <text x="24" y="29" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#fff4dc" fontFamily="Georgia">
          $
        </text>
      </svg>
    )
  return <>{icon}</>
}

export function ReactionMenu({ onOpen, choose, solo }: { onOpen: () => void; choose: (item: string) => void; solo: boolean }) {
  const anchor = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [throws, setThrows] = useState(false)
  const options = Object.entries(catalog).filter(([, v]) => !!v.targeted === throws)

  function dismiss() {
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }
  useEffect(() => {
    if (!open) return
    function outside(e: Event) {
      if (!anchor.current?.contains(e.target as Node)) setOpen(false)
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') dismiss()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  return (
    <div className="reactionAnchor" ref={anchor}>
      <button
        ref={trigger}
        className="reactionTrigger"
        aria-expanded={open}
        aria-controls={open ? 'reaction-wheel' : undefined}
        title={open ? 'Close reactions' : 'Emotes and throwables'}
        aria-label="Emotes and throwables"
        onClick={() => {
          if (open) return dismiss()
          onOpen()
          setThrows(false)
          setOpen(true)
        }}
      >
        {open ? (
          <svg viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M6 18 18 6" />
          </svg>
        ) : (
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.8"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9.5" />
            <path d="M8 14q4 6 8 0M9 9v1m6-1v1" />
          </svg>
        )}
      </button>
      {open && (
        <div className="reactionWheel" id="reaction-wheel" role="group" aria-label="Table reactions">
          <div className="wheelTabs">
            <button aria-pressed={!throws} onClick={() => setThrows(false)}>
              Emotes
            </button>
            <button aria-pressed={throws} onClick={() => setThrows(true)}>
              Throwables
            </button>
          </div>
          <div className="dial">
            {options.map(([item, def], i) => {
              const angle = options.length === 1 ? 0 : 146 * (i / (options.length - 1) - 0.5)
              return (
                <button
                  key={item}
                  className="choice"
                  aria-label={def.label}
                  disabled={throws && solo}
                  style={
                    {
                      '--angle': angle + 'deg',
                      '--size': Math.min(0.45, 2.38 / Math.max(1, options.length - 1)),
                    } as CSSProperties
                  }
                  onClick={() => {
                    dismiss()
                    choose(item)
                  }}
                >
                  <span aria-hidden="true">
                    <SymbolArt item={item} />
                  </span>
                  <span className="choiceLabel">{def.label}</span>
                </button>
              )
            })}
          </div>
          {throws && solo && <div className="soloHint">Waiting for another player</div>}
        </div>
      )}
    </div>
  )
}

interface Shown {
  id: number
  item: string
  sender: string
  target?: string
}

function portrait(ring: HTMLElement, userId: string) {
  return Array.from(ring.querySelectorAll<HTMLElement>('[data-player]'))
    .find((node) => node.dataset.player === userId)
    ?.querySelector('.portrait')
}

const flightMs = 730
function Toss({ event, ring, audio }: { event: Shown; ring: RefObject<HTMLDivElement>; audio: MutableRefObject<RoomAudio | null> }) {
  const effect = useRef<HTMLDivElement>(null)
  const item = catalog[event.item]
  useLayoutEffect(() => {
    const container = effect.current
    if (!container || !ring.current) return
    const from = portrait(ring.current, event.sender),
      to = event.target ? portrait(ring.current, event.target) : undefined
    if (!from || !to) {
      container.hidden = true
      return
    }
    const frame = ring.current.getBoundingClientRect()
    const center = (node: Element) => {
      const r = node.getBoundingClientRect()
      return [r.left + r.width / 2 - frame.left, r.top + r.height / 2 - frame.top]
    }
    const [x, y] = center(from),
      [tx, ty] = center(to)
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    const duration = reduced ? 0 : flightMs
    audio.current?.reaction(item.sound, (tx / frame.width) * 1.6 - 0.8, duration)
    container.style.left = tx + 'px'
    container.style.top = ty + 'px'
    const object = container.firstElementChild as HTMLElement
    const distance = Math.hypot(tx - x, ty - y)
    const lift = Math.min(150, distance * 0.38, Math.max(30, (ty + y) / 2 - 28))
    if (!reduced) {
      const path = Array.from({ length: 32 }, (_, i) => {
        const t = i / 31
        const arc = 4 * t * (1 - t)
        const dx = (x - tx) * (1 - t),
          dy = (y - ty) * (1 - t) - arc * lift
        const angle = item.spin
          ? 360 * item.spin * t
          : (Math.atan2(tx - x, y - ty) * 180) / Math.PI - 45
        return { transform: `translate(${dx}px,${dy}px) rotate(${angle}deg) scale(${1 + arc * 0.45})` }
      })
      object.animate(path, { duration })
      for (const [i, particle] of [...container.querySelectorAll('i')].entries()) {
        const a = (i * Math.PI) / 6
        const reach = (i % 2 ? 1 : 0.68) * (item.burstSize || 64)
        particle.animate(
          [
            { transform: 'scale(.4)', opacity: 1 },
            { transform: `translate(${reach * Math.cos(a)}px,${reach * Math.sin(a)}px) rotate(105deg)`, opacity: 0 },
          ],
          { delay: duration, duration: 620, easing: 'ease-out', fill: 'forwards' }
        )
      }
    }
    object.animate([{ opacity: 1 }, { opacity: 1, offset: 0.55 }, { opacity: 0 }], {
      delay: duration,
      duration: 600,
      fill: 'forwards',
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <div ref={effect} className="toss" aria-hidden="true" style={{ color: item.color }}>
      <span>
        <SymbolArt item={event.item} />
      </span>
      {Array.from({ length: 12 }, (_, i) => (
        <i key={i}>{item.burst}</i>
      ))}
    </div>
  )
}

interface ReactionOptions {
  tableId: string | null
  me: string
  /** Players who can be thrown at: everyone else seated at the table. */
  targets: string[]
  names: Record<string, string>
  ring: RefObject<HTMLDivElement>
  audio: MutableRefObject<RoomAudio | null>
  subscribe: (listener: EventListener) => () => void
  sendEmote: (emote: string) => void
  throwItem: (item: string, targetUserId: string) => void
  /** The player turned reactions off in settings: draw nothing, offer nothing. */
  enabled: boolean
}

export function useReactions({ tableId, me, targets, names, ring, audio, subscribe, sendEmote, throwItem, enabled }: ReactionOptions) {
  const [armed, arm] = useState<string | null>(null)
  const [shown, setShown] = useState<Shown[]>([])
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())
  const counter = useRef(0)
  const enabledRef = useRef(enabled)
  enabledRef.current = enabled

  useEffect(() => {
    const live = timers.current
    const unsubscribe = subscribe((event: GameEvent) => {
      if (event.eventType !== 'player-emoted' && event.eventType !== 'item-thrown') return
      if (event.tableId !== tableId || !enabledRef.current || document.hidden) return
      const item = event.eventType === 'player-emoted' ? event.emote : event.item
      const def = catalog[item]
      if (!def) return
      const entry: Shown = {
        id: ++counter.current,
        item,
        sender: event.userId,
        target: event.eventType === 'item-thrown' ? event.targetUserId : undefined,
      }
      if (!entry.target) audio.current?.reaction(def.sound, 0, 0)
      setShown((prev) => [...prev, entry])
      const timer = setTimeout(
        () => {
          live.delete(timer)
          setShown((prev) => prev.filter((e) => e.id !== entry.id))
        },
        entry.target ? flightMs + 650 : 3000
      )
      live.add(timer)
    })
    return () => {
      unsubscribe()
      live.forEach(clearTimeout)
      live.clear()
    }
  }, [subscribe, tableId, audio])

  const solo = targets.length === 0
  useEffect(() => {
    if (!armed) return
    const cancel = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) arm(null)
    }
    window.addEventListener('keydown', cancel)
    if (solo) arm(null)
    return () => window.removeEventListener('keydown', cancel)
  }, [armed, solo])

  function choose(item: string) {
    if (catalog[item].targeted) arm(item)
    else sendEmote(item)
  }
  const latest = shown.at(-1)
  return {
    choose,
    solo,
    cancelTarget: () => arm(null),
    armed,
    emote: (userId: string) => shown.findLast((e) => !e.target && e.sender === userId),
    target: (userId: string) =>
      armed && userId !== me && targets.includes(userId) ? (
        <button
          className="throwTarget"
          aria-label={'Throw ' + catalog[armed].label + ' at ' + (names[userId] ?? userId)}
          onClick={() => {
            throwItem(armed, userId)
            arm(null)
          }}
        />
      ) : null,
    cancel: armed && (
      <button className="cancelToss" onClick={() => arm(null)} aria-label="Cancel throw">
        <span>
          <SymbolArt item={armed} />
        </span>
        Pick a player　×
      </button>
    ),
    overlay: (
      <>
        {shown
          .filter((e) => e.target)
          .map((event) => (
            <Toss key={event.id} event={event} ring={ring} audio={audio} />
          ))}
        <div className="reactionReader" role="status">
          {latest &&
            (names[latest.sender] ?? 'Someone') +
              ' · ' +
              catalog[latest.item].label +
              (latest.target ? ' at ' + (names[latest.target] ?? 'someone') : '')}
        </div>
      </>
    ),
  }
}
