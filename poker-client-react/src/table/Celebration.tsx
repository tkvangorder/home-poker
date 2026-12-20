import { useLayoutEffect, useRef, type CSSProperties, type RefObject } from 'react'
import { chipCounts, type Payout } from '../game/payouts'

/** One chip's flight from the pot to a winner, and the gap before the next chip leaves. */
const FLIGHT_MS = 640
const STAGGER_MS = 45
const SPARKS = 12
const CONFETTI = 96
const confettiColors = ['#ffd76a', '#ff6b6b', '#5fd3a8', '#6fa8ff', '#f4ead2', '#d48cff']
const rand = (from: number, to: number) => from + Math.random() * (to - from)

/** When the last chip of a payout of `chips` chips lands, in milliseconds from the start. */
export function arrivalMs(chips: number): number {
  return FLIGHT_MS + Math.max(0, chips - 1) * STAGGER_MS
}

/**
 * The pot going to its winners: chips cross the table from the middle to each winning
 * seat, the seat bumps and sparks as they land, and the amount rises off it. When the
 * person at this screen is a winner, confetti falls over the table.
 *
 * It only decorates: the amounts, the winner's glow and the announcement are drawn by
 * the table itself, so nothing is lost when motion is reduced or a seat cannot be found.
 * Mount it with a fresh `key` for each hand; it plays once.
 */
export function Celebration({
  payouts,
  me,
  ring,
  money,
}: {
  payouts: Payout[]
  me: string
  ring: RefObject<HTMLDivElement>
  money: (cents: number) => string
}) {
  const root = useRef<HTMLDivElement>(null)
  const counts = chipCounts(payouts)
  const mine = payouts.some((p) => p.userId === me)

  useLayoutEffect(() => {
    const table = ring.current
    const container = root.current
    if (!table || !container) return
    const frame = table.getBoundingClientRect()
    const centre = (node: Element) => {
      const r = node.getBoundingClientRect()
      return [r.left + r.width / 2 - frame.left, r.top + r.height / 2 - frame.top]
    }
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    const pot = table.querySelector('.pot .chipStack') ?? table.querySelector('.centerpiece')
    const [px, py] = pot ? centre(pot) : [frame.width / 2, frame.height / 2]
    const spread = frame.width * 0.022

    for (const node of container.querySelectorAll<HTMLElement>('.payout')) {
      const seat = Array.from(table.querySelectorAll<HTMLElement>('[data-player]'))
        .find((s) => s.dataset.player === node.dataset.winner)
        ?.querySelector<HTMLElement>('.portrait')
      if (!seat) {
        node.hidden = true
        continue
      }
      const [tx, ty] = centre(seat)
      node.style.left = tx + 'px'
      node.style.top = ty + 'px'
      const chips = [...node.querySelectorAll<HTMLElement>('.flyChip')]
      const arrival = reduced ? 0 : arrivalMs(chips.length)
      const winnings = node.querySelector<HTMLElement>('.winnings')!
      if (reduced) {
        winnings.animate([{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { duration: 2200 })
        continue
      }

      const lift = Math.min(70, Math.hypot(px - tx, py - ty) * 0.16)
      chips.forEach((chip, i) => {
        const sx = px - tx + rand(-spread, spread),
          sy = py - ty + rand(-spread, spread) * 0.5
        const ex = rand(-spread, spread) * 0.4,
          ey = rand(-spread, spread) * 0.3
        chip.animate(
          [
            { transform: `translate(${sx}px,${sy}px) scale(.85)`, opacity: 1 },
            { transform: `translate(${(sx + ex) / 2}px,${(sy + ey) / 2 - lift}px) scale(1.2)`, opacity: 1 },
            { transform: `translate(${ex}px,${ey}px) scale(.9)`, opacity: 1 },
          ],
          // Held at the pot until its turn, gone the moment it lands.
          { delay: i * STAGGER_MS, duration: FLIGHT_MS, easing: 'cubic-bezier(.65,0,.35,1)', fill: 'backwards' }
        )
      })
      seat.animate([{ scale: 1 }, { scale: 1.18, offset: 0.4 }, { scale: 1 }], {
        delay: arrival,
        duration: 460,
        easing: 'ease-out',
      })
      for (const [i, spark] of [...node.querySelectorAll<HTMLElement>('.spark')].entries()) {
        const angle = (i * 2 * Math.PI) / SPARKS
        const reach = (i % 2 ? 1 : 0.62) * frame.width * 0.062
        spark.animate(
          [
            { transform: 'scale(.4)', opacity: 1 },
            { transform: `translate(${reach * Math.cos(angle)}px,${reach * Math.sin(angle)}px) scale(1)`, opacity: 0 },
          ],
          { delay: arrival, duration: 700, easing: 'ease-out' }
        )
      }
      const rise = seat.getBoundingClientRect().height * 0.7
      winnings.animate(
        [
          { transform: 'translate(-50%,-50%) scale(.5)', opacity: 0 },
          { transform: 'translate(-50%,-50%) scale(1.15)', opacity: 1, offset: 0.1 },
          { transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: 0.16 },
          { transform: `translate(-50%,calc(-50% - ${rise * 0.6}px)) scale(1)`, opacity: 1, offset: 0.7 },
          { transform: `translate(-50%,calc(-50% - ${rise}px)) scale(1)`, opacity: 0 },
        ],
        { delay: arrival, duration: 2400 }
      )
    }

    if (reduced) return
    for (const piece of container.querySelectorAll<HTMLElement>('.confetti')) {
      piece.style.left = rand(0, frame.width) + 'px'
      const fall = frame.height * rand(0.7, 1.05)
      piece.animate(
        [
          { transform: `translate(0,${rand(-140, -20)}px) rotate(0deg)`, opacity: 1 },
          { opacity: 1, offset: 0.8 },
          {
            transform: `translate(${rand(-70, 70)}px,${fall}px) rotate(${rand(-720, 720)}deg) rotateX(${rand(360, 1080)}deg)`,
            opacity: 0,
          },
        ],
        { delay: rand(0, 650), duration: rand(1900, 3400), easing: 'cubic-bezier(.25,.45,.6,1)' }
      )
    }
    // Plays once for the hand it was mounted for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div ref={root} className="celebration" aria-hidden="true">
      {payouts.map((p, n) => (
        <div key={p.userId} className="payout" data-winner={p.userId}>
          {Array.from({ length: counts[n] }, (_, i) => (
            <i key={i} className="flyChip" />
          ))}
          {Array.from({ length: SPARKS }, (_, i) => (
            <span key={i} className="spark" />
          ))}
          <b className="winnings">+{money(p.amount)}</b>
        </div>
      ))}
      {mine &&
        Array.from({ length: CONFETTI }, (_, i) => (
          <em
            key={i}
            className="confetti"
            style={{ '--tint': confettiColors[i % confettiColors.length], '--size': 0.7 + (i % 5) * 0.15 } as CSSProperties}
          />
        ))}
    </div>
  )
}
