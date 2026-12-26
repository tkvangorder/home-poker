import { useEffect, useRef, useState } from 'react'
import type { PlayerAction } from '../api/types'
import { betOptions, betOrRaise, betStep, checkOrCall, clampTo, potSized, stepBet } from '../game/betting'
import { formatAmount, formatBlinds, parseAmount, toAmountText } from '../game/money'
import type { TableState } from '../game/reducer'
import { useTableSettings } from '../game/settings'
import { Icon } from './ui'

/**
 * The player's controls when the action is on them: fold, check or call, and a
 * sized bet or raise. The bet is sized with the presets, the amount box or the arrows
 * beside it; one arrow click is a small or a big blind, as chosen in the table settings.
 * Keyboard: F folds, C checks or calls, R or B bets/raises, and the up and down arrow
 * keys in the amount box work the arrows.
 */
export function ActionBar({
  table,
  position,
  stack,
  acted,
  act,
}: {
  table: TableState
  position: number
  stack: number
  /** An action chosen ahead of the turn has already gone out for it. */
  acted: boolean
  act: (action: PlayerAction) => void
}) {
  const options = betOptions(table, position, stack)
  const { stepUnit, display } = useTableSettings()
  const inBlinds = display === 'BB'
  // What "1" typed in the amount box is worth.
  const unit = inBlinds ? options.bigBlind : 100
  const step = betStep(options, stepUnit)
  const money = (cents: number) => formatAmount(cents, options.bigBlind, display)
  const [amount, setAmount] = useState(options.minTo)
  const [text, setText] = useState(toAmountText(amount, unit))
  const [clicked, setSent] = useState(false)
  const sent = clicked || acted
  const turnKey = `${table.handNumber}:${table.phase}:${table.actionDeadline}`
  const lastTurn = useRef(turnKey)

  // A new turn: start the bet box from scratch and let the buttons work again.
  useEffect(() => {
    if (lastTurn.current === turnKey) return
    lastTurn.current = turnKey
    const start = options.minTo
    setAmount(start)
    setText(toAmountText(start, unit))
    setSent(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnKey])

  const raiseTo = clampTo(options, amount)

  // The box changed between dollars and big blinds: show the same bet in the new unit.
  useEffect(() => {
    setText(toAmountText(raiseTo, unit))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unit])
  const allIn = raiseTo >= options.maxTo

  function send(action: PlayerAction) {
    if (sent) return
    setSent(true)
    act(action)
  }
  function choose(to: number) {
    const next = clampTo(options, to)
    setAmount(next)
    setText(toAmountText(next, unit))
  }
  const bump = (direction: 1 | -1) => choose(stepBet(options, raiseTo, direction, step))

  // Keyboard shortcuts, unless the player is typing somewhere.
  const latest = useRef({ options, raiseTo, send })
  latest.current = { options, raiseTo, send }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      const target = e.target as HTMLElement
      if (e.metaKey || e.ctrlKey || e.altKey || target.closest('input,textarea,select,dialog')) return
      const { options: o, raiseTo: to, send: go } = latest.current
      const k = e.key.toLowerCase()
      if (k === 'f') go({ type: 'fold' })
      else if (k === 'c' || k === 'k') go(checkOrCall(o))
      else if ((k === 'r' || k === 'b') && o.canRaise) go(betOrRaise(o, to))
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const callLabel = options.toCall > 0 ? (options.callIsAllIn ? 'All in ' : 'Call ') + money(options.toCall) : 'Check'
  const raiseLabel = (allIn ? 'All in ' : options.hasOpenBet ? 'Raise to ' : 'Bet ') + money(raiseTo)
  const presets: Array<[string, number]> = [
    ['Min', options.minTo],
    ['½ Pot', potSized(options, 0.5, table.currentBet)],
    ['Pot', potSized(options, 1, table.currentBet)],
    ['All in', options.maxTo],
  ]

  return (
    <div className="actionBar" role="group" aria-label="Your action">
      {table.actionDeadline && <Countdown deadline={table.actionDeadline} />}
      {options.canRaise && options.maxTo > options.minTo && (
        <div className="sizing">
          <div className="presets">
            {presets.map(([label, value]) => (
              <button key={label} type="button" aria-pressed={raiseTo === value} onClick={() => choose(value)}>
                {label}
              </button>
            ))}
          </div>
          <div className="stepper">
            <button
              type="button"
              className="arrow"
              disabled={raiseTo <= options.minTo}
              aria-label={'Lower bet by ' + money(step)}
              title={'Lower bet by ' + money(step)}
              onClick={() => bump(-1)}
            >
              <Icon name="down" />
            </button>
            <label className="amount">
              {!inBlinds && <span>$</span>}
              <input
                inputMode="decimal"
                autoComplete="off"
                aria-label={inBlinds ? 'Bet amount in big blinds' : 'Bet amount in dollars'}
                value={text}
                onFocus={(e) => e.target.select()}
                onChange={(e) => {
                  setText(e.target.value)
                  const cents = parseAmount(e.target.value, unit)
                  if (cents != null) setAmount(clampTo(options, cents))
                }}
                onBlur={() => setText(toAmountText(raiseTo, unit))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                  else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                    e.preventDefault()
                    bump(e.key === 'ArrowUp' ? 1 : -1)
                  }
                }}
              />
              {inBlinds && <span>BB</span>}
              {display === 'BOTH' && <small>({formatBlinds(raiseTo, options.bigBlind)})</small>}
            </label>
            <button
              type="button"
              className="arrow"
              disabled={raiseTo >= options.maxTo}
              aria-label={'Raise bet by ' + money(step)}
              title={'Raise bet by ' + money(step)}
              onClick={() => bump(1)}
            >
              <Icon name="up" />
            </button>
          </div>
        </div>
      )}
      <div className="choices">
        <button className="fold" disabled={sent} onClick={() => send({ type: 'fold' })}>
          Fold <kbd>F</kbd>
        </button>
        <button className="call" disabled={sent} onClick={() => send(checkOrCall(options))}>
          {callLabel} <kbd>C</kbd>
        </button>
        {options.canRaise && (
          <button className="advance" disabled={sent} onClick={() => send(betOrRaise(options, raiseTo))}>
            {raiseLabel} <kbd>R</kbd>
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * An invisible stand-in with the shape of the tallest action bar. The bar under the table
 * always holds one, so the table keeps its size when the real action bar comes and goes.
 * Being built from the same markup, it follows the action bar's styles at every screen size.
 */
export function ActionBarSpace() {
  return (
    <div className="actionBar actionBarSpace" aria-hidden="true">
      <div className="countdown">Your turn</div>
      <div className="sizing">
        <div className="presets">
          <button type="button" tabIndex={-1} disabled>
            Min
          </button>
        </div>
        <div className="stepper">
          <button type="button" className="arrow" tabIndex={-1} disabled>
            <Icon name="down" />
          </button>
          <label className="amount">
            <span>$</span>
            <input tabIndex={-1} disabled />
          </label>
        </div>
      </div>
      <div className="choices">
        <button className="fold" tabIndex={-1} disabled>
          Fold <kbd>F</kbd>
        </button>
      </div>
    </div>
  )
}

function Countdown({ deadline }: { deadline: string }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1000))
  return (
    <div className={'countdown' + (seconds <= 5 ? ' urgent' : '')} aria-live={seconds <= 5 ? 'assertive' : 'off'}>
      Your turn · {seconds}s
    </div>
  )
}
