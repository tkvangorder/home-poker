import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createGame, displayName, login, register, RequestError, searchGames, signOut } from '../api/rest'
import type { CashGameDetails, GameStatus, Session } from '../api/types'
import { formatMoney, parseDollars } from '../game/money'
import { defaultTheme, themes } from '../table/Studio'
import { Avatar } from '../table/ui'
import { Landscape } from './Landscape'

type Modal = '' | 'login' | 'register' | 'create'

const STATUS_LABEL: Record<GameStatus, string> = {
  SCHEDULED: 'Scheduled',
  SEATING: 'Seating',
  ACTIVE: 'In play',
  BALANCING: 'In play',
  PAUSED: 'Paused',
  COMPLETED: 'Finished',
}

export function Lobby({
  session,
  enter,
  pendingGame,
}: {
  session: Session | null
  enter: (gameId: string) => void
  /** A game the visitor tried to open before signing in. */
  pendingGame: string | null
}) {
  const [games, setGames] = useState<CashGameDetails[]>([])
  const [loaded, setLoaded] = useState(false)
  const [modal, show] = useState<Modal>(pendingGame && !session ? 'login' : '')
  const [error, fail] = useState('')
  const [query, search] = useState('')
  const [finished, showFinished] = useState(false)
  const intent = useRef<string | null>(pendingGame)

  useEffect(() => {
    if (!session) {
      setGames([])
      setLoaded(false)
      return
    }
    let live = true
    const refresh = () =>
      searchGames(finished)
        .then((list) => {
          if (!live) return
          setGames(list)
          setLoaded(true)
          fail((message) => (message === 'Could not reach the card room.' ? '' : message))
        })
        .catch((err: RequestError) => live && fail(err.status === 0 ? 'Could not reach the card room.' : err.message))
    refresh()
    const timer = setInterval(refresh, 5000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [session, finished])

  function dialog(value: Modal) {
    show(value)
    fail('')
  }
  function open(gameId: string | 'create') {
    if (!session) {
      intent.current = gameId
      return dialog('login')
    }
    if (gameId === 'create') dialog('create')
    else enter(gameId)
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    try {
      if (modal === 'login') {
        await login(data.loginId.trim(), data.password)
      } else if (modal === 'register') {
        if (data.password !== data.confirm) return fail('The passwords do not match.')
        await register({
          loginId: data.loginId.trim(),
          password: data.password,
          name: data.name.trim(),
          alias: data.alias.trim() || data.name.trim(),
          email: data.email.trim(),
          phone: data.phone.trim(),
          serverPasscode: data.passcode,
        })
      } else if (modal === 'create') {
        const smallBlind = parseDollars(data.smallBlind)
        const bigBlind = parseDollars(data.bigBlind)
        const maxBuyIn = parseDollars(data.maxBuyIn)
        if (!smallBlind || !bigBlind || !maxBuyIn) return fail('Enter the blinds and the maximum buy-in.')
        if (bigBlind <= smallBlind) return fail('The big blind must be more than the small blind.')
        const start = data.start ? new Date(data.start) : new Date()
        const game = await createGame({
          name: data.name.trim(),
          gameType: 'TEXAS_HOLDEM',
          startTime: start.toISOString(),
          smallBlind,
          bigBlind,
          maxBuyIn,
        })
        dialog('')
        return enter(game.id)
      }
      dialog('')
      const next = intent.current
      intent.current = null
      if (next === 'create') dialog('create')
      else if (next) enter(next)
    } catch (err) {
      fail(err instanceof RequestError ? err.message : 'Something went wrong. Please try again.')
    }
  }

  const list = games
    .filter((g) => g.name?.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => rank(a.status) - rank(b.status) || a.startTime.localeCompare(b.startTime))
  const live = list.find((g) => g.status === 'ACTIVE' || g.status === 'SEATING')
  const register_ = modal === 'register'
  const create = modal === 'create'

  return (
    <div className="lobby">
      <header>
        <nav>
          <strong>
            <span>♛</span> Home Poker
          </strong>
          <div className="grow" />
          {session ? (
            <>
              <b>{displayName(session)}</b>
              <button onClick={signOut}>Sign out</button>
            </>
          ) : (
            <>
              <button onClick={() => dialog('login')}>Log in</button>
              <button className="gold" onClick={() => dialog('register')}>
                Sign up
              </button>
            </>
          )}
        </nav>
      </header>
      <main>
        {!modal && error && <p role="alert">{error}</p>}
        <section className="hero">
          <Landscape />
          <div className="copy">
            <small>◆ &nbsp; THE HOME GAME</small>
            <h1>Take a seat.</h1>
            <p>No-limit Texas Hold’em with the regulars. Real stacks, real pots.</p>
            <button className="gold" disabled={!!session && !live} onClick={() => (live ? open(live.id) : open('create'))}>
              {session ? (live ? 'Join ' + live.name : 'No game running') : 'Sign in to play'} &nbsp; →
            </button>
            <button className="outline" onClick={() => open('create')}>
              ＋ Create game
            </button>
          </div>
        </section>
        <div className="tools">
          <h2>Games</h2>
          {session && (
            <small className="live">
              ● &nbsp; {games.length} {finished ? 'games' : 'open'}
            </small>
          )}
          <div className="grow" />
          <button className={finished ? 'selected' : ''} aria-pressed={finished} onClick={() => showFinished(!finished)}>
            Include finished {finished ? '✓' : ''}
          </button>
          <input
            type="search"
            placeholder="Search games"
            aria-label="Search games"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        {list.map((g) => {
          const theme = themes[defaultTheme(g.id)]
          const players = (g.players ?? []).filter((p) => p.status !== 'OUT')
          const closed = g.status === 'COMPLETED'
          return (
            <article key={g.id}>
              <img className="thumb" alt="" src={theme.image} />
              <div className="title">
                <h3>{g.name || 'Untitled game'}</h3>
                <label>
                  <span className={'status ' + g.status.toLowerCase()}>{STATUS_LABEL[g.status]}</span> ·{' '}
                  {formatMoney(g.smallBlind)} / {formatMoney(g.bigBlind)} · up to {formatMoney(g.maxBuyIn)} ·{' '}
                  {g.status === 'SCHEDULED' ? 'starts ' + when(g.startTime) : 'hosted by ' + displayName(g.owner)}
                </label>
              </div>
              <div className="faces">
                {players.slice(0, 9).map((p) => (
                  <Avatar key={p.user.id} userId={p.user.id} name={displayName(p.user)} />
                ))}
              </div>
              <b>{players.length}</b>
              <button className="join" disabled={closed} onClick={() => open(g.id)}>
                {closed ? 'Finished' : g.status === 'ACTIVE' || g.status === 'PAUSED' ? 'Join game' : 'Take a seat'}
              </button>
            </article>
          )
        })}
        {session && loaded && !list.length && <p>No games yet. Create one and invite the regulars.</p>}
        {!session && <p>Sign in to see the games in progress.</p>}
      </main>
      {modal && (
        <div className="shade">
          <form role="dialog" aria-label={modal} onSubmit={submit} key={modal}>
            <button
              type="button"
              className="close"
              aria-label="Close"
              onClick={() => {
                intent.current = null
                dialog('')
              }}
            >
              ✕
            </button>
            <small>♛ &nbsp; HOME POKER</small>
            <h2>{create ? 'Create a game' : register_ ? 'Join the club' : 'Welcome back'}</h2>
            {create ? (
              <>
                <label>
                  Game name
                  <input name="name" required autoFocus maxLength={40} placeholder="Friday night" />
                </label>
                <div className="seatFields">
                  <label>
                    Small blind ($)
                    <input name="smallBlind" inputMode="decimal" defaultValue="0.25" required />
                  </label>
                  <label>
                    Big blind ($)
                    <input name="bigBlind" inputMode="decimal" defaultValue="0.50" required />
                  </label>
                </div>
                <div className="seatFields">
                  <label>
                    Max buy-in ($)
                    <input name="maxBuyIn" inputMode="decimal" defaultValue="60" required />
                  </label>
                  <label>
                    Starts
                    <input name="start" type="datetime-local" defaultValue={localNow()} />
                  </label>
                </div>
                <p>Seating opens shortly before the start time. An admin starts play once two players have bought in.</p>
              </>
            ) : register_ ? (
              <>
                <div className="seatFields">
                  <label>
                    Login ID
                    <input name="loginId" required autoFocus autoComplete="username" maxLength={40} />
                  </label>
                  <label>
                    Table name
                    <input name="alias" maxLength={20} placeholder="Shown at the table" />
                  </label>
                </div>
                <label>
                  Full name
                  <input name="name" required autoComplete="name" />
                </label>
                <div className="seatFields">
                  <label>
                    Email
                    <input name="email" type="email" required autoComplete="email" />
                  </label>
                  <label>
                    Phone
                    <input name="phone" type="tel" required autoComplete="tel" />
                  </label>
                </div>
                <div className="seatFields">
                  <label>
                    Password
                    <input type="password" name="password" required autoComplete="new-password" />
                  </label>
                  <label>
                    Confirm
                    <input type="password" name="confirm" required autoComplete="new-password" />
                  </label>
                </div>
                <label>
                  Club passcode
                  <input type="password" name="passcode" required placeholder="Ask the host" />
                </label>
                <p>Only you and the admins see your email and phone.</p>
              </>
            ) : (
              <>
                <label>
                  Login ID
                  <input name="loginId" required autoFocus autoComplete="username" />
                </label>
                <label>
                  Password
                  <input type="password" name="password" required autoComplete="current-password" />
                </label>
              </>
            )}
            {error && <p role="alert">{error}</p>}
            <button className="gold">{create ? 'Create game' : register_ ? 'Create account' : 'Log in'}</button>
            {!create && (
              <button type="button" onClick={() => dialog(register_ ? 'login' : 'register')}>
                {register_ ? 'I already have an account' : 'Sign up'}
              </button>
            )}
          </form>
        </div>
      )}
    </div>
  )
}

function rank(status: GameStatus): number {
  return { ACTIVE: 0, BALANCING: 0, PAUSED: 1, SEATING: 2, SCHEDULED: 3, COMPLETED: 4 }[status] ?? 5
}

function when(iso: string): string {
  const date = new Date(iso)
  return date.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })
}

/** Now, in the form a datetime-local input wants. */
function localNow(): string {
  const now = new Date()
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset())
  return now.toISOString().slice(0, 16)
}
