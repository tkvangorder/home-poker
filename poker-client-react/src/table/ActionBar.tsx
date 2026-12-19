import { useEffect, useRef, useState } from 'react'
import type { PlayerAction } from '../api/types'
import { betOptions, betOrRaise, betStep, checkOrCall, clampTo, potSized } from '../game/betting'
import { formatMoney, parseDollars, toDollarText } from '../game/money'
import type { TableState } from '../game/reducer'

/**
 * The player's controls when the action is on them: fold, check or call, and a
 * sized bet or raise. Keyboard: F folds, C checks or calls, R or B bets/raises.
 */
export function ActionBar({
  table,
  position,
  stack,
  act,
}: {
  table: TableState
  position: number
  stack: number
  act: (action: PlayerAction) => void
}) {
  const options = betOptions(table, position, stack)
  const [amount, setAmount] = useState(options.minTo)
  const [text, setText] = useState(toDollarText(amount))
  const [sent, setSent] = useState(false)
  const turnKey = `${table.handNumber}:${table.phase}:${table.actionDeadline}`
  const lastTurn = useRef(turnKey)

  // A new turn: start the bet box from scratch and let the buttons work again.
  useEffect(() => {
    if (lastTurn.current === turnKey) return
    lastTurn.current = turnKey
    const start = options.minTo
    setAmount(start)
    setText(toDollarText(start))
    setSent(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnKey])

  const raiseTo = clampTo(options, amount)
  const allIn = raiseTo >= options.maxTo

  function send(action: PlayerAction) {
    if (sent) return
    setSent(true)
    act(action)
  }
  function choose(to: number) {
    const next = clampTo(options, to)
    setAmount(next)
    setText(toDollarText(next))
  }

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

  const callLabel = options.toCall > 0 ? (options.callIsAllIn ? 'All in ' : 'Call ') + formatMoney(options.toCall) : 'Check'
  const raiseLabel = (allIn ? 'All in ' : options.hasOpenBet ? 'Raise to ' : 'Bet ') + formatMoney(raiseTo)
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
          <input
            type="range"
            aria-label="Bet size"
            min={options.minTo}
            max={options.maxTo}
            step={betStep(options)}
            value={raiseTo}
            onChange={(e) => choose(Number(e.target.value))}
          />
          <label className="amount">
            <span>$</span>
            <input
              inputMode="decimal"
              aria-label="Bet amount in dollars"
              value={text}
              onFocus={(e) => e.target.select()}
              onChange={(e) => {
                setText(e.target.value)
                const cents = parseDollars(e.target.value)
                if (cents != null) setAmount(clampTo(options, cents))
              }}
              onBlur={() => setText(toDollarText(raiseTo))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              }}
            />
          </label>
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
