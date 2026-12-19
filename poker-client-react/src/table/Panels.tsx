import { useEffect, useRef, useState, type ReactNode } from 'react'
import { MAX_CHAT_LENGTH, type GameStatus } from '../api/types'
import { formatMoney, parseDollars, toDollarText } from '../game/money'
import type { GameState, LogEntry } from '../game/reducer'
import type { Mix } from './roomAudio'
import { Avatar, Icon } from './ui'

export type PanelName = 'Table chat' | 'Standings' | 'Sound & effects' | 'How to play' | 'Host controls'

/** A modal side panel. Escape, the close button or a click outside closes it. */
function Drawer({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return (
    <dialog
      className="drawer"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <div>
        <button className="close" aria-label="Close" onClick={close}>
          <Icon name="close" />
        </button>
        <h2>{title}</h2>
        {children}
      </div>
    </dialog>
  )
}

export function ChatPanel({
  game,
  me,
  send,
  close,
}: {
  game: GameState
  me: string
  send: (message: string) => boolean
  close: () => void
}) {
  const [tab, setTab] = useState<'chat' | 'log'>('chat')
  const [failed, setFailed] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const entries = game.log.filter((e) => (tab === 'chat' ? e.kind === 'chat' : e.kind !== 'chat'))
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [entries.length, tab])
  return (
    <Drawer title="Table chat" close={close}>
      <div className="drawerTabs">
        <button aria-pressed={tab === 'chat'} onClick={() => setTab('chat')}>
          Chat
        </button>
        <button aria-pressed={tab === 'log'} onClick={() => setTab('log')}>
          Hand log
        </button>
      </div>
      <div className="conversation" aria-live="polite">
        {entries.length ? (
          entries.map((entry) => <Line key={entry.id} entry={entry} game={game} me={me} />)
        ) : (
          <p>{tab === 'chat' ? 'Say hello to the table.' : 'Nothing has happened yet.'}</p>
        )}
        <div ref={end} />
      </div>
      {tab === 'chat' && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const input = e.currentTarget.elements.namedItem('message') as HTMLInputElement
            const message = input.value.trim()
            if (!message) return
            if (send(message)) {
              input.value = ''
              setFailed(false)
            } else setFailed(true)
          }}
        >
          <input
            autoFocus
            placeholder="Message everyone in the game"
            aria-label="Message"
            maxLength={MAX_CHAT_LENGTH}
            name="message"
            required
            autoComplete="off"
          />
          <button className="gold">Send</button>
        </form>
      )}
      {failed && <p role="alert">Not connected. Try again in a moment.</p>}
    </Drawer>
  )
}

function Line({ entry, game, me }: { entry: LogEntry; game: GameState; me: string }) {
  const time = new Date(entry.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (entry.kind === 'chat') {
    const sender = entry.senderId ?? ''
    return (
      <p className={'line chat' + (sender === me ? ' mine' : '')}>
        <b>{game.players[sender]?.name ?? sender}</b> {entry.text}
        <time>{time}</time>
      </p>
    )
  }
  return (
    <p className={'line ' + entry.kind}>
      {entry.text}
      <time>{time}</time>
    </p>
  )
}

export function StandingsPanel({
  game,
  me,
  pictures,
  close,
}: {
  game: GameState
  me: string
  pictures: Record<string, string>
  close: () => void
}) {
  const players = Object.values(game.players).sort((a, b) => b.chipCount - a.chipCount)
  return (
    <Drawer title="Standings" close={close}>
      {players.length === 0 && <p>Nobody has joined yet.</p>}
      {players.map((p) => {
        const net = p.chipCount - p.buyInTotal
        const notes = [
          p.userId === me ? 'You' : '',
          p.tableId == null ? 'Not seated' : '',
          p.away ? 'Away' : '',
          p.connected ? '' : 'Disconnected',
          p.buyInTotal ? 'In for ' + formatMoney(p.buyInTotal) : '',
        ].filter(Boolean)
        return (
          <div className="standing" key={p.userId}>
            <Avatar userId={p.userId} name={p.name} picture={pictures[p.userId]} />
            <div className="grow">
              <b>{p.name}</b>
              <label>{notes.join(' · ')}</label>
            </div>
            <div className="numbers">
              <strong>{formatMoney(p.chipCount)}</strong>
              {p.buyInTotal > 0 && (
                <span className={net > 0 ? 'up' : net < 0 ? 'down' : ''}>
                  {net > 0 ? '+' : ''}
                  {formatMoney(net)}
                </span>
              )}
            </div>
          </div>
        )
      })}
    </Drawer>
  )
}

export function SoundPanel({
  mix,
  adjust,
  reactions,
  setReactions,
  close,
}: {
  mix: Mix
  adjust: (change: Partial<Mix>) => void
  reactions: boolean
  setReactions: (on: boolean) => void
  close: () => void
}) {
  const labels: Record<'room' | 'chips' | 'cards' | 'reactions', string> = {
    room: 'Room ambience',
    chips: 'Chips',
    cards: 'Cards & turn chime',
    reactions: 'Reactions',
  }
  return (
    <Drawer title="Sound & effects" close={close}>
      <div className="mixer">
        {(Object.keys(labels) as Array<keyof typeof labels>).map((key) => (
          <label key={key}>
            {labels[key]}
            <output>{mix[key]}%</output>
            <input
              type="range"
              min="0"
              max="100"
              value={mix[key]}
              onChange={(e) => adjust({ [key]: Number(e.target.value), muted: false })}
            />
          </label>
        ))}
        <label className="toggle">
          <input type="checkbox" checked={reactions} onChange={(e) => setReactions(e.target.checked)} />
          Show emotes and throwables
        </label>
        <button className="gold" onClick={() => adjust({ muted: !mix.muted })}>
          {mix.muted ? 'Turn sound on' : 'Mute all'}
        </button>
      </div>
    </Drawer>
  )
}

export function HelpPanel({ close }: { close: () => void }) {
  return (
    <Drawer title="How to play" close={close}>
      <p>
        This is a no-limit Texas Hold’em cash game. Buy in to take a seat. You can top up between hands, up to the
        game’s maximum buy-in.
      </p>
      <p>
        Everyone gets two private cards. Five shared cards follow: three on the flop, then the turn and the river. A
        round of betting comes before the flop and after each new card. The best five-card hand wins the pot.
      </p>
      <p>
        On your turn, <b>Fold</b> (F), <b>Check</b> or <b>Call</b> (C), or <b>Bet</b> or <b>Raise</b> (R). Use the
        slider, the amount box or the presets to size your bet. If your timer runs out you check or fold and are
        marked away until you say you are back.
      </p>
      <p>
        After the hand you can tap your cards to show them. The smile beside your name sends an emote, or throws
        something at another player. Press Escape to cancel a throw.
      </p>
      <p>The camera button switches between the angled and overhead views. The brush restyles the room for you only.</p>
    </Drawer>
  )
}

export function HostPanel({
  status,
  seated,
  send,
  close,
}: {
  status: GameStatus | null
  seated: number
  send: (commandId: 'start-game' | 'pause-game' | 'resume-game' | 'end-game') => void
  close: () => void
}) {
  const [confirmEnd, setConfirmEnd] = useState(false)
  return (
    <Drawer title="Host controls" close={close}>
      <p>
        The game is <b>{(status ?? 'loading').toLowerCase()}</b>. {seated} player{seated === 1 ? '' : 's'} seated.
      </p>
      <div className="hostActions">
        {status === 'SEATING' &&
          (seated >= 2 ? (
            <button className="gold" onClick={() => send('start-game')}>
              Start the game
            </button>
          ) : (
            <p>Two players have to buy in before you can start.</p>
          ))}
        {status === 'SCHEDULED' && <p>Seating opens shortly before the start time.</p>}
        {status === 'ACTIVE' && <button onClick={() => send('pause-game')}>Pause after this hand</button>}
        {status === 'PAUSED' && (
          <button className="gold" onClick={() => send('resume-game')}>
            Resume
          </button>
        )}
        {status && status !== 'COMPLETED' && (
          <>
            {confirmEnd ? (
              <button className="danger" onClick={() => send('end-game')}>
                Yes, end the game
              </button>
            ) : (
              <button onClick={() => setConfirmEnd(true)}>End the game…</button>
            )}
          </>
        )}
      </div>
    </Drawer>
  )
}

/**
 * Asks for chips: to take a seat, to rebuy after going broke, or to top up.
 * `room` is the most this player may still add (null while the game's limit is unknown).
 */
export function BuyInDialog({
  reason,
  room,
  bigBlind,
  deadline,
  buyIn,
  watch,
  close,
}: {
  reason: 'take-seat' | 'rebuy' | 'add-on'
  room: number | null
  bigBlind: number
  /** While the table holds the deal for this player's rebuy: when it stops waiting. */
  deadline: string | null
  buyIn: (cents: number) => void
  /** Decline: just watch (and give up the seat if the table is waiting). */
  watch?: () => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const suggested = room ?? Math.max(bigBlind * 100, 100)
  const [text, setText] = useState(toDollarText(suggested))
  const cents = parseDollars(text)
  const tooMuch = room != null && cents != null && cents > room
  const valid = cents != null && cents > 0 && !tooMuch
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  const title = reason === 'take-seat' ? 'Take a seat' : reason === 'rebuy' ? 'Out of chips' : 'Add chips'
  const decline = watch ?? close
  return (
    <dialog
      className="drawer buyIn"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        decline()
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) buyIn(cents)
        }}
      >
        <small>♛ &nbsp; THE CAGE</small>
        <h2>{title}</h2>
        <p>
          {reason === 'take-seat'
            ? 'Buy in and the dealer will seat you at the table with the most room.'
            : reason === 'rebuy'
              ? 'Rebuy to stay in your seat, or watch for a while.'
              : 'Add chips to your stack. They play from the next hand.'}
          {room != null && <> You can add up to {formatMoney(room)}.</>}
        </p>
        {deadline && <Deadline deadline={deadline} />}
        <label>
          Amount
          <span className="money">
            <span>$</span>
            <input
              autoFocus
              inputMode="decimal"
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-invalid={!valid}
              onFocus={(e) => e.target.select()}
            />
          </span>
        </label>
        {room != null && room > 0 && (
          <div className="presets">
            {[0.25, 0.5, 1].map((share) => (
              <button type="button" key={share} onClick={() => setText(toDollarText(Math.max(1, Math.round(room * share))))}>
                {share === 1 ? 'Max' : share * 100 + '%'}
              </button>
            ))}
          </div>
        )}
        {tooMuch && <p role="alert">That is more than the maximum buy-in allows.</p>}
        {room === 0 && <p role="alert">You are already at the maximum buy-in.</p>}
        <button className="gold" disabled={!valid}>
          Buy in{cents ? ' for ' + formatMoney(cents) : ''}
        </button>
        <button type="button" onClick={decline}>
          {watch ? 'Just watch' : 'Cancel'}
        </button>
      </form>
    </dialog>
  )
}

function Deadline({ deadline }: { deadline: string }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1000))
  return <p className="deadline">The table is holding the next hand for you · {seconds}s</p>
}
