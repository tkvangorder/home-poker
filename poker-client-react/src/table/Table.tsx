import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { getGame, isAdmin } from '../api/rest'
import type { CashGameDetails, GameEvent, Session } from '../api/types'
import { buyInPrompt, shouldGiveUpSeat } from '../game/buyIn'
import { cardIndex, handName, isKnown, sameCard } from '../game/cards'
import { formatMoney } from '../game/money'
import { describeAction, seatViews, totalPot, viewedTable, type GameState, type SeatView, type TableState } from '../game/reducer'
import { useGame, usePictures } from '../game/useGame'
import { ActionBar } from './ActionBar'
import { Choreographer, pacing, type CardSlot } from './choreography'
import { BuyInDialog, ChatPanel, HelpPanel, HostPanel, SoundPanel, StandingsPanel, type PanelName } from './Panels'
import { ReactionMenu, SymbolArt, useReactions } from './Reactions'
import { createRoomAudio, type Mix, type RoomAudio } from './roomAudio'
import { Environment, Studio, themes, useAppearance } from './Studio'
import { TableScene, type Timeline } from './TableScene'
import { Avatar, Cards, Clock, Icon, type CardView } from './ui'
import '../styles/table.css'
import '../styles/studio.css'
import '../styles/reactions.css'
import '../styles/poker.css'

class ViewBoundary extends React.Component<{ failed: () => void; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    this.props.failed()
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

/** Which of the nine places around the rail each seat takes, from the bottom going clockwise. */
const places: Record<number, number[]> = {
  4: [0, 2, 4, 7],
  6: [0, 1, 3, 5, 6, 8],
  9: [0, 1, 2, 3, 4, 5, 6, 7, 8],
}
/** How far from its seat toward the middle a seat's chips sit. */
const betReach: Record<string, number> = { s0: 0.5, s4: 0.5, s5: 0.5, s1: 0.42, s8: 0.42 }

const defaultMix: Mix = { room: 32, chips: 55, cards: 62, reactions: 55, muted: false }
function savedMix(): Mix {
  try {
    const saved = { ...defaultMix, ...JSON.parse(localStorage.getItem('pokerReact.sound') ?? '{}') }
    if (
      typeof saved.muted === 'boolean' &&
      (['room', 'chips', 'cards', 'reactions'] as const).every(
        (k) => Number.isFinite(saved[k]) && saved[k] >= 0 && saved[k] <= 100
      )
    )
      return saved
  } catch {
    // Fall back to the defaults.
  }
  return defaultMix
}
function savedFlag(key: string, fallback: boolean): boolean {
  try {
    const value = localStorage.getItem(key)
    return value == null ? fallback : value === 'true'
  } catch {
    return fallback
  }
}
function saveFlag(key: string, value: boolean) {
  try {
    localStorage.setItem(key, String(value))
  } catch {
    // Not saved; the choice lasts until the page closes.
  }
}
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function TableView({ gameId, session, onLeave }: { gameId: string; session: Session; onLeave: () => void }) {
  const { state: game, connection, send, subscribe } = useGame(gameId, session)
  const me = session.id
  const admin = isAdmin(session)
  const [details, setDetails] = useState<CashGameDetails | null>(null)
  useEffect(() => {
    getGame(gameId)
      .then(setDetails)
      .catch(() => setDetails(null))
  }, [gameId])
  const pictures = usePictures(game.pictures)

  const table = viewedTable(game, me)
  const player = game.players[me]
  const seated = player?.tableId != null && player.tableId === table?.tableId
  const myPosition = seated ? (player.seatPosition ?? null) : null
  const seats = table ? seatViews(game, table) : {}
  const numberOfSeats = places[table?.numberOfSeats ?? 9] ? (table?.numberOfSeats ?? 9) : 9
  const hero = myPosition ?? 1
  const mySeat = myPosition != null ? seats[myPosition] : undefined

  // ----- look, sound, camera -----
  const settings = useAppearance(gameId, me)
  const { look, editing, edit } = settings
  const track = themes[look.ambience].sound
  const [panel, open] = useState<PanelName | ''>('')
  const [mix, setMix] = useState(savedMix)
  const [reactionsOn, setReactionsOn] = useState(() => savedFlag('pokerReact.reactions', true))
  const [flat, setFlat] = useState(false)
  const [top, setTop] = useState(() => savedFlag('pokerReact.overhead', false))
  const ring = useRef<HTMLDivElement>(null)
  const audio = useRef<RoomAudio | null>(null)
  const timeline = useRef<Timeline>({ start: 0, duration: 0.39, spacing: 0.088, reduced: reducedMotion() })
  useEffect(() => {
    audio.current?.ambience(track)
  }, [track])
  useEffect(
    () => () => {
      audio.current?.close()
      audio.current = null
    },
    []
  )
  const adjust = useCallback(
    (change: Partial<Mix>) => {
      setMix((current) => {
        const next = { ...current, ...change }
        try {
          localStorage.setItem('pokerReact.sound', JSON.stringify(next))
        } catch {
          // Not saved.
        }
        try {
          if (!audio.current && !next.muted && window.AudioContext) audio.current = createRoomAudio()
          audio.current?.mix(next)
          audio.current?.ambience(track)
        } catch (err) {
          console.warn('Sound unavailable', err)
        }
        return next
      })
    },
    [track]
  )
  /** Browsers only allow sound after a gesture: start it with the first tap on the table. */
  const wake = () => {
    if (!audio.current && !mix.muted) adjust({})
  }
  const viewFailed = useCallback(() => setFlat(true), [])

  // ----- seats around the rail -----
  const ringSeats = Array.from({ length: numberOfSeats }, (_, i) => ({
    position: ((hero - 1 + i) % numberOfSeats) + 1,
    slot: 's' + places[numberOfSeats][i],
    offset: i,
  }))
  const slotOf = (position: number) => ringSeats.find((s) => s.position === position)?.slot ?? 's0'
  const panOf = (position: number) => {
    const offset = ringSeats.find((s) => s.position === position)?.offset ?? 0
    return -0.85 * Math.sin((offset * 2 * Math.PI) / numberOfSeats)
  }
  const panRef = useRef(panOf)
  panRef.current = panOf

  // ----- cards and their motion -----
  const winning = useMemo(() => {
    const cards = table?.potResults?.flatMap((p) => p.winners.flatMap((w) => w.winningCards ?? [])) ?? []
    return cards
  }, [table?.potResults])
  const winners = new Set(table?.potResults?.flatMap((p) => p.winners.map((w) => w.userId)) ?? [])
  const showdown = winning.length > 0

  const holeCards: Record<number, CardView[]> = {}
  const slots: CardSlot[] = []
  for (const seat of Object.values(seats)) {
    if (!seat.cards?.length) continue
    const own = seat.userId === me
    const folded = seat.status === 'FOLDED'
    const anyShown = seat.cards.some((c) => c.showCard)
    // A folded hand goes into the muck unless it is ours or its owner showed it.
    if (folded && !own && !anyShown) continue
    holeCards[seat.position] = seat.cards.map((c, i) => {
      const value = isKnown(c, own) ? cardIndex(c.card) : null
      const win = value != null && showdown && winning.some((w) => sameCard(w, c.card))
      return { key: `s${seat.position}-${i}`, value, win, dim: folded || (showdown && value != null && !win) }
    })
    holeCards[seat.position].forEach((c, i) => slots.push({ key: c.key, value: c.value, seat: seat.position, index: i }))
  }
  const board: CardView[] = (table?.communityCards ?? []).map((c, i) => {
    const win = showdown && winning.some((w) => sameCard(w, c))
    return { key: 'b' + i, value: cardIndex(c), win, dim: showdown && !win }
  })
  board.forEach((c, i) => slots.push({ key: c.key, value: c.value, seat: null, index: i }))

  const choreographer = useRef(new Choreographer())
  const dealer = table?.dealerPosition ?? 1
  const choreography = choreographer.current.update({
    slots,
    dealOrder: (seat) => (seat - dealer - 1 + numberOfSeats) % numberOfSeats,
    pan: panOf,
  })
  const withMotion = (c: CardView): CardView => ({ ...c, motion: choreography.motions[c.key] })
  const cardCount = slots.length

  useLayoutEffect(() => {
    if (!choreography.epoch || choreography.kind === 'none') return
    const reduced = reducedMotion()
    const { spacing, duration } = pacing(choreography.kind, reduced)
    timeline.current = { start: performance.now(), spacing, duration, reduced }
    audio.current?.deal(
      reduced ? { duration: 0.16, spacing: 0 } : { spacing, duration },
      reduced ? choreography.pans.slice(0, 1) : choreography.pans,
      choreography.kind === 'reveal'
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choreography.epoch])

  // ----- chips in front of seats, and the button -----
  const [anchors, setAnchors] = useState<Record<string, { x: number; y: number }>>({})
  useLayoutEffect(() => {
    const element = ring.current
    if (!element) return
    const measure = () => {
      const area = element.getBoundingClientRect()
      if (!area.width) return
      const next: Record<string, { x: number; y: number }> = {}
      element.querySelectorAll<HTMLElement>('.seat[data-position]').forEach((node) => {
        const r = node.getBoundingClientRect()
        next[node.dataset.position!] = {
          x: ((r.left + r.width / 2 - area.left) / area.width) * 100,
          y: ((r.top + r.height / 2 - area.top) / area.height) * 100,
        }
      })
      setAnchors((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [top, flat, numberOfSeats])
  const toward = (slot: string, reach: number, side = 0) => {
    const a = anchors[slot]
    if (!a) return undefined
    const cx = 50,
      cy = 47
    const dx = cx - a.x,
      dy = cy - a.y
    const length = Math.hypot(dx, dy) || 1
    return {
      left: a.x + dx * reach + (-dy / length) * side + '%',
      top: a.y + dy * reach + (dx / length) * side * 1.6 + '%',
    } as CSSProperties
  }

  // ----- reactions -----
  const names = Object.fromEntries(Object.values(game.players).map((p) => [p.userId, p.name]))
  const reactions = useReactions({
    tableId: table?.tableId ?? null,
    me,
    targets: Object.values(seats)
      .map((s) => s.userId)
      .filter((id) => id !== me),
    names,
    ring,
    audio,
    subscribe,
    enabled: reactionsOn,
    sendEmote: (emote) => table && send({ commandId: 'send-emote', tableId: table.tableId, emote }),
    throwItem: (item, targetUserId) =>
      table && send({ commandId: 'throw-item', tableId: table.tableId, item, targetUserId }),
  })

  // ----- sounds and notices from the event stream -----
  const [notice, setNotice] = useState<{ id: number; text: string } | null>(null)
  useEffect(
    () =>
      subscribe((event: GameEvent, state: GameState) => {
        const viewed = viewedTable(state, me)
        const here = (e: { tableId?: string | null }) => e.tableId != null && e.tableId === viewed?.tableId
        switch (event.eventType) {
          case 'user-message':
            if (event.severity !== 'INFO') setNotice({ id: Date.now(), text: event.message })
            break
          case 'system-error':
            setNotice({ id: Date.now(), text: event.message || 'The server could not handle that.' })
            break
          case 'player-acted':
            if (here(event) && ['call', 'bet', 'raise'].includes(event.action.type)) {
              const amount = 'amount' in event.action ? event.action.amount : 0
              const bigBlind = viewed?.bigBlindAmount || 1
              audio.current?.chips(panRef.current(event.seatPosition), Math.log2(1 + amount / bigBlind))
            }
            break
          case 'blind-posted':
            if (here(event)) audio.current?.chips(panRef.current(event.seatPosition), 0.4)
            break
          case 'showdown-result': {
            const first = event.potResults[0]?.winners[0]
            if (here(event) && first) audio.current?.sweep(panRef.current(first.seatPosition))
            break
          }
          case 'action-on-player':
            if (here(event) && event.userId === me) audio.current?.chime()
            break
        }
      }),
    [subscribe, me]
  )
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 4200)
    return () => clearTimeout(timer)
  }, [notice])

  // ----- buying in -----
  const prompt = buyInPrompt({
    gameStatus: game.status,
    player: player ? { chipCount: player.chipCount, tableId: player.tableId } : null,
    tablePhase: table?.phase ?? null,
    seatStatus: mySeat?.status ?? null,
  })
  const [watching, setWatching] = useState(false)
  const [addOn, setAddOn] = useState(false)
  const gaveUpFor = useRef<string | null>(null)
  const chips = player?.chipCount ?? 0
  useEffect(() => {
    if (chips > 0) setWatching(false)
    else setAddOn(false)
  }, [chips])
  const rebuyDeadline = table?.rebuy?.userIds.includes(me) ? table.rebuy.deadline : null
  useEffect(() => {
    // A busted player who chose to watch frees their seat, so nobody waits out the clock for them.
    if (!shouldGiveUpSeat(watching, rebuyDeadline, gaveUpFor.current)) return
    gaveUpFor.current = rebuyDeadline
    send({ commandId: 'give-up-seat' })
  }, [watching, rebuyDeadline, send])
  const maxBuyIn = details?.maxBuyIn ?? 0
  const room = maxBuyIn > 0 ? Math.max(0, maxBuyIn - chips) : null
  const buyIn = (amount: number) => {
    wake()
    if (send({ commandId: 'buy-in', amount })) {
      setAddOn(false)
      setWatching(false)
    } else setNotice({ id: Date.now(), text: 'Not connected. Try again in a moment.' })
  }

  // ----- what to say in the middle -----
  const inHand = !!table && !!table.phase && !['WAITING_FOR_PLAYERS', 'PREDEAL', 'HAND_COMPLETE'].includes(table.phase)
  const handOver = table?.phase === 'HAND_COMPLETE' || (table?.phase === 'SHOWDOWN' && !!table.potResults)
  const playing = inHand || (handOver && (table?.handNumber ?? 0) > 0) || board.length > 0
  const seatedCount = Object.values(game.players).filter((p) => p.tableId != null).length
  const onClock = table?.actionPosition != null ? seats[table.actionPosition] : undefined
  const myTurn = !!table && myPosition != null && table.actionPosition === myPosition && inHand
  const potTotal = table ? totalPot(table) : 0

  const announcement = (() => {
    if (connection.status === 'connecting' && !game.status) return 'Finding your table…'
    switch (game.status) {
      case null:
        return 'Finding your table…'
      case 'SCHEDULED':
        return 'Seating opens soon'
      case 'SEATING':
        return seatedCount >= 2 ? 'Waiting for the host' : 'Waiting for players'
      case 'PAUSED':
        if (!inHand) return 'Game paused'
        break
      case 'COMPLETED':
        return 'Game over'
    }
    if (handOver && table?.potResults?.length) {
      const all = table.potResults.flatMap((p) => p.winners)
      const byUser = new Map<string, number>()
      for (const w of all) byUser.set(w.userId, (byUser.get(w.userId) ?? 0) + w.amount)
      if (byUser.size > 1) return 'Split pot'
      const [[userId, amount]] = [...byUser.entries()]
      return (userId === me ? 'You win ' : (names[userId] ?? 'Winner') + ' wins ') + formatMoney(amount)
    }
    switch (table?.phase) {
      case 'DEAL':
        return 'Dealing…'
      case 'PRE_FLOP_BETTING':
        return 'Pre-flop'
      case 'FLOP':
      case 'FLOP_BETTING':
        return 'The flop'
      case 'TURN':
      case 'TURN_BETTING':
        return 'The turn'
      case 'RIVER':
      case 'RIVER_BETTING':
        return 'The river'
      case 'SHOWDOWN':
        return 'Showdown'
      case 'PREDEAL':
        return table.rebuy ? 'Waiting for rebuys' : 'Shuffling up'
      case 'WAITING_FOR_PLAYERS':
        return 'Waiting for players'
    }
    return game.gameName || 'Card room'
  })()

  const subline = (() => {
    if (handOver && table?.potResults?.length) {
      const described = table.potResults
        .flatMap((p) => p.winners)
        .map((w) => w.handDescription && handName(w.handDescription))
        .filter((d) => d && d !== 'Last player standing')
      return described.length ? [...new Set(described)].join(' · ') : 'Everyone else folded'
    }
    if (myTurn) return 'Your turn'
    if (onClock) return onClock.name + ' to act'
    if (game.status === 'SEATING' && !seated) return 'Buy in to take a seat'
    if (table?.rebuy) return 'Waiting on ' + table.rebuy.userIds.map((id) => names[id] ?? id).join(', ')
    const sb = table?.smallBlindAmount || game.smallBlind
    const bb = table?.bigBlindAmount || game.bigBlind
    return bb ? `Blinds ${formatMoney(sb)} / ${formatMoney(bb)}` : ''
  })()

  // ----- the bar under the table -----
  const canShow =
    !!mySeat?.cards?.some((c) => !c.showCard) &&
    (table?.phase === 'SHOWDOWN' || table?.phase === 'HAND_COMPLETE') &&
    !!table
  const showCards = (cardIndexes?: number[]) => {
    if (table) send({ commandId: 'show-cards', tableId: table.tableId, cardIndexes })
  }
  const leave = () => {
    if (seated && chips > 0 && !window.confirm('Leave the game? Your seat will be given up.')) return
    send({ commandId: 'leave-game' })
    onLeave()
  }
  const lastChat = game.log.findLast((e) => e.kind === 'chat' && e.senderId !== me)?.id ?? 0
  const [seenChat, setSeenChat] = useState(lastChat)
  useEffect(() => {
    if (panel === 'Table chat') setSeenChat(lastChat)
  }, [panel, lastChat])

  let middle: React.ReactNode
  if (connection.status === 'closed') {
    middle = (
      <button className="advance" onClick={() => location.reload()}>
        Reconnect
      </button>
    )
  } else if (reactions.armed) {
    middle = reactions.cancel
  } else if (myTurn && table && myPosition != null) {
    middle = <ActionBar table={table} position={myPosition} stack={mySeat?.chipCount ?? chips} act={(action) => {
      wake()
      send({ commandId: 'player-action-command', tableId: table.tableId, action })
    }} />
  } else if (player?.away && seated) {
    middle = (
      <button className="advance" onClick={() => send({ commandId: 'im-back' })}>
        I’m back
      </button>
    )
  } else if (prompt !== 'none' && watching) {
    middle = (
      <button className="advance" onClick={() => setWatching(false)}>
        Buy in
      </button>
    )
  } else if (canShow) {
    middle = (
      <button className="advance" onClick={() => showCards()}>
        Show my cards
      </button>
    )
  } else if (admin && game.status === 'SEATING' && seatedCount >= 2) {
    middle = (
      <button className="advance" onClick={() => send({ commandId: 'start-game' })}>
        Start the game
      </button>
    )
  } else {
    middle = (
      <div className="waitingNote" aria-live="polite">
        {!seated
          ? game.status === 'COMPLETED'
            ? 'This game is over'
            : 'Watching this table'
          : onClock
            ? 'Waiting for ' + onClock.name
            : game.status === 'SEATING'
              ? admin
                ? 'Two players must buy in to start'
                : 'Waiting for the host to start'
              : 'Waiting for the next hand'}
      </div>
    )
  }

  const dialog =
    prompt !== 'none' && !watching ? (
      <BuyInDialog
        key={prompt}
        reason={prompt}
        room={room}
        bigBlind={table?.bigBlindAmount || game.bigBlind}
        deadline={rebuyDeadline}
        buyIn={buyIn}
        watch={() => setWatching(true)}
        close={() => setWatching(true)}
      />
    ) : addOn ? (
      <BuyInDialog
        reason="add-on"
        room={room}
        bigBlind={table?.bigBlindAmount || game.bigBlind}
        deadline={null}
        buyIn={buyIn}
        close={() => setAddOn(false)}
      />
    ) : null

  const signature = `${choreography.epoch}|${cardCount}|${hero}|${slots.map((s) => s.key + (s.value ?? '')).join(',')}|${slots.length}`
  const statusLine = [
    seatedCount + (seatedCount === 1 ? ' player' : ' players'),
    table?.handNumber ? 'Hand #' + table.handNumber : null,
    game.status === 'PAUSED' ? 'Paused' : null,
  ]
    .filter(Boolean)
    .join('　◆　')

  return (
    <div className={'tableLayout' + (editing ? ' editing' : '')}>
      <main
        className="salon"
        data-room={look.theme}
        data-shape={look.shape}
        data-back={look.back}
        onPointerDown={wake}
        style={
          {
            '--felt': look.felt,
            '--leather': look.rail,
            '--wood': look.wood,
            '--trim': look.trim,
            '--accent': look.accent,
            '--halo': look.glow / 100,
            '--exposure': 0.5 + look.brightness * 0.007,
          } as CSSProperties
        }
      >
        <Environment look={look} />
        <div className="hud">
          <div className="viewTools">
            <button onClick={leave} aria-label="Leave table">
              <Icon name="back" />
              <span>Leave</span>
            </button>
            {!flat && (
              <button
                aria-label="Overhead view"
                title="Switch camera"
                aria-pressed={top}
                onClick={() => {
                  setTop(!top)
                  saveFlag('pokerReact.overhead', !top)
                }}
              >
                <Icon name="camera" />
              </button>
            )}
          </div>
          <div className="roomName">
            <h1>{game.gameName || details?.name || 'Card room'}</h1>
            <span>{statusLine}</span>
          </div>
          <div className="preferences">
            {seated && chips > 0 && (
              <button
                aria-label="Add chips"
                title={room === 0 ? 'You are at the maximum buy-in' : 'Add chips'}
                disabled={room === 0}
                onClick={() => setAddOn(true)}
              >
                <Icon name="chips" />
              </button>
            )}
            {admin && (
              <button aria-label="Host controls" title="Host controls" onClick={() => open('Host controls')}>
                <Icon name="key" />
              </button>
            )}
            <button
              aria-label="Customize table"
              title="Customize table"
              aria-expanded={editing}
              onClick={() => edit(!editing)}
            >
              <Icon name="brush" />
            </button>
            <button aria-label="How to play" title="How to play" onClick={() => open('How to play')}>
              <Icon name="help" />
            </button>
            <button aria-label="Sound and effects" title="Sound and effects" onClick={() => open('Sound & effects')}>
              <Icon name={mix.muted ? 'mute' : 'sound'} />
            </button>
          </div>
        </div>
        {connection.status !== 'connected' && connection.status !== 'connecting' && (
          <p className="connection" role="status">
            {connection.status === 'reconnecting' ? 'Connection lost. Reconnecting…' : connection.detail || 'Disconnected.'}
          </p>
        )}
        <div className="stage">
          <div ref={ring} className={'ring ' + (flat ? 'classic' : top ? 'model overhead' : 'model angled')}>
            {!flat && (
              <ViewBoundary failed={viewFailed}>
                <TableScene
                  look={look}
                  ring={ring}
                  top={top}
                  timeline={timeline}
                  round={table?.handNumber ?? 0}
                  count={cardCount}
                  signature={signature}
                  failed={viewFailed}
                />
              </ViewBoundary>
            )}
            <div className="rail">
              <div className="cushion">
                <div className="brass">
                  <div className="cloth" />
                </div>
              </div>
            </div>
            <div className={'centerpiece ' + (!playing ? 'waiting' : '')} aria-live="polite">
              <div className="emblem" style={look.emblem === 'None' ? { visibility: 'hidden' } : {}}>
                <Icon name={look.emblem === 'Crown' ? 'crown' : look.emblem} />
              </div>
              <div className="announcement">{announcement}</div>
              {playing ? (
                <Cards cards={board.map(withMotion)} slots={5 - board.length} />
              ) : (
                <small>◆　{game.gameName ? game.gameName.toUpperCase() : 'CARD ROOM'}　◆</small>
              )}
              {potTotal > 0 && (
                <div className="pot">
                  <ChipStack amount={potTotal} />
                  <span>Pot {formatMoney(potTotal)}</span>
                  {table && table.pots.length > 1 && (
                    <em>
                      {table.pots.map((p, i) => (i === 0 ? 'Main ' : 'Side ') + formatMoney(p.amount)).join(' · ')}
                    </em>
                  )}
                </div>
              )}
              <div className="subline">{subline}</div>
            </div>
            {ringSeats.map(({ position, slot }) => (
              <Seat
                key={slot}
                slot={slot}
                position={position}
                seat={seats[position]}
                me={me}
                table={table}
                cards={holeCards[position]?.map(withMotion)}
                picture={seats[position] ? pictures[seats[position].userId] : undefined}
                winner={!!seats[position] && winners.has(seats[position].userId) && handOver}
                reactions={reactions}
                reactionsOn={reactionsOn}
                canShow={canShow}
                showCard={(i) => showCards([i])}
                openSeat={prompt === 'take-seat' ? () => setWatching(false) : undefined}
                wake={wake}
              />
            ))}
            {Object.values(seats).map((seat) => {
              const slot = slotOf(seat.position)
              if (!seat.bet) return null
              const style = toward(slot, betReach[slot] ?? 0.36)
              return (
                style && (
                  <div key={'bet' + seat.position} className="bet" style={style} aria-label={`${seat.name} bet ${formatMoney(seat.bet)}`}>
                    <ChipStack amount={seat.bet} />
                    <span>{formatMoney(seat.bet)}</span>
                  </div>
                )
              )
            })}
            {table?.dealerPosition != null && toward(slotOf(table.dealerPosition), 0.24, 5) && (
              <div className="dealerButton" style={toward(slotOf(table.dealerPosition), 0.24, 5)} title="Dealer">
                D
              </div>
            )}
            {reactionsOn && reactions.overlay}
          </div>
        </div>
        <div className={'controls' + (myTurn ? ' acting' : '')}>
          <button aria-label="Table chat" onClick={() => open('Table chat')}>
            <Icon name="chat" />
            <span>Chat</span>
            {seenChat !== lastChat && <i />}
          </button>
          {middle}
          <button aria-label="Standings" onClick={() => open('Standings')}>
            <Icon name="scores" />
            <span>Standings</span>
          </button>
        </div>
        {notice && (
          <p key={notice.id} className="notice" role="alert">
            {notice.text}
          </p>
        )}
        {panel === 'Table chat' && (
          <ChatPanel
            game={game}
            me={me}
            send={(message) => send({ commandId: 'send-chat-message', message })}
            close={() => open('')}
          />
        )}
        {panel === 'Standings' && <StandingsPanel game={game} me={me} pictures={pictures} close={() => open('')} />}
        {panel === 'Sound & effects' && (
          <SoundPanel
            mix={mix}
            adjust={adjust}
            reactions={reactionsOn}
            setReactions={(on) => {
              setReactionsOn(on)
              saveFlag('pokerReact.reactions', on)
            }}
            close={() => open('')}
          />
        )}
        {panel === 'How to play' && <HelpPanel close={() => open('')} />}
        {panel === 'Host controls' && (
          <HostPanel
            status={game.status}
            seated={seatedCount}
            send={(commandId) => {
              send({ commandId })
              open('')
            }}
            close={() => open('')}
          />
        )}
        {!panel && dialog}
      </main>
      {editing && <Studio settings={settings} me={me} />}
    </div>
  )
}

function Seat({
  slot,
  position,
  seat,
  me,
  table,
  cards,
  picture,
  winner,
  reactions,
  reactionsOn,
  canShow,
  showCard,
  openSeat,
  wake,
}: {
  slot: string
  position: number
  seat: SeatView | undefined
  me: string
  table: TableState | null
  cards: CardView[] | undefined
  picture: string | undefined
  winner: boolean
  reactions: ReturnType<typeof useReactions>
  reactionsOn: boolean
  canShow: boolean
  showCard: (index: number) => void
  openSeat?: () => void
  wake: () => void
}) {
  const spot = 'seat ' + slot
  if (!seat)
    return (
      <div className={spot + ' vacant'} data-position={slot}>
        {openSeat ? (
          <button className="sitHere" onClick={openSeat}>
            <span>+</span>
            Take a seat
          </button>
        ) : (
          <>
            <span>+</span>
            Seat {position}
          </>
        )}
      </div>
    )
  const own = seat.userId === me
  const emote = reactionsOn ? reactions.emote(seat.userId) : undefined
  const status = winner
    ? 'winner'
    : seat.status === 'TO_ACT'
      ? 'acting'
      : seat.status === 'FOLDED'
        ? 'folded'
        : seat.status === 'WAITING' || seat.status === 'SITTING_OUT'
          ? 'sittingOut'
          : ''
  const badge = seat.away
    ? 'Away'
    : seat.status === 'ALL_IN'
      ? 'All in'
      : seat.action
        ? badgeFor(seat.action.type, 'amount' in seat.action ? seat.action.amount : 0)
        : seat.status === 'WAITING' && table?.phase && table.phase !== 'WAITING_FOR_PLAYERS'
          ? 'Next hand'
          : null
  const blind =
    table?.smallBlindPosition === position && !table.potResults
      ? 'SB'
      : table?.bigBlindPosition === position && !table.potResults
        ? 'BB'
        : null
  const describe = [
    seat.name,
    own ? 'you' : '',
    formatMoney(seat.chipCount),
    seat.action ? describeAction(seat.action) : '',
    seat.away ? 'away' : '',
    seat.connected ? '' : 'disconnected',
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <div data-player={seat.userId} data-position={slot} className={spot + ' ' + status} title={describe}>
      {cards && cards.length > 0 && (
        <Cards
          cards={cards}
          className={own ? 'own' : ''}
          onCard={own && canShow ? (i) => cards[i] && showCard(i) : undefined}
        />
      )}
      <div className="portrait">
        {seat.status === 'TO_ACT' && table?.actionDeadline && <Clock deadline={table.actionDeadline} />}
        {emote ? (
          <div key={emote.id} className="portraitEmote">
            <SymbolArt item={emote.item} />
          </div>
        ) : (
          <Avatar userId={seat.userId} name={seat.name} picture={picture} />
        )}
        {winner ? (
          <i>
            <Icon name="crown" />
          </i>
        ) : blind ? (
          <i className="blind">{blind}</i>
        ) : null}
      </div>
      <div className="plate">
        <b>
          {seat.name}
          {!seat.connected && <span className="offline" title="Disconnected" />}
        </b>
        <span>{seat.status === 'ALL_IN' && seat.chipCount === 0 ? 'All in' : formatMoney(seat.chipCount)}</span>
        {badge && <div className={'badge badge-' + badge.split(' ')[0].toLowerCase()}>{badge}</div>}
      </div>
      {seat.handDescription && <div className="handName">{seat.handDescription}</div>}
      {own ? (
        <>
          <small>YOU</small>
          {reactionsOn && table && (
            <ReactionMenu
              onOpen={() => {
                wake()
                reactions.cancelTarget()
              }}
              choose={reactions.choose}
              solo={reactions.solo}
            />
          )}
        </>
      ) : (
        reactionsOn && reactions.target(seat.userId)
      )}
    </div>
  )
}

function badgeFor(type: string, amount: number): string {
  switch (type) {
    case 'fold':
      return 'Fold'
    case 'check':
      return 'Check'
    case 'call':
      return 'Call ' + formatMoney(amount)
    case 'bet':
      return 'Bet ' + formatMoney(amount)
    case 'raise':
      return 'Raise ' + formatMoney(amount)
  }
  return type
}

/** A little stack of chips whose height hints at the amount. */
function ChipStack({ amount }: { amount: number }) {
  const count = Math.max(1, Math.min(6, Math.round(Math.log10(Math.max(1, amount)) * 1.4)))
  return (
    <span className="chipStack" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <i key={i} style={{ '--n': i } as CSSProperties} />
      ))}
    </span>
  )
}
