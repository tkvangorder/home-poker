import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createGame, displayName, getPictureFileIds, isAdmin, login, register, RequestError, searchGames, signOut } from '../api/rest'
import type { CashGameDetails, GameStatus, Session } from '../api/types'
import { formatMoney, parseDollars } from '../game/money'
import { usePictures } from '../game/useGame'
import { defaultTheme, themes } from '../table/Studio'
import { UsersDialog } from '../admin/Users'
import { ProfileDialog } from '../profile/Profile'
import { Avatar } from '../table/ui'

type Modal = '' | 'login' | 'register' | 'create' | 'profile' | 'users'

/** The club's name, on the title page and the game browser. */
const CLUB = 'Chico Degens Poker Club'

const STATUS_LABEL: Record<GameStatus, string> = {
  SCHEDULED: 'Scheduled',
  SEATING: 'Seating',
  ACTIVE: 'In play',
  BALANCING: 'In play',
  PAUSED: 'Paused',
  COMPLETED: 'Finished',
}

/**
 * The front door. Signed out, it is the title page: the club's picture with Log in and
 * Sign up. Signed in, it is the game browser: the list of games, search, and Create game.
 */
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
  // Whose profile picture is which file; a player without one gets a stock portrait.
  const [pictureFiles, setPictureFiles] = useState<Record<string, string>>({})
  const pictures = usePictures(pictureFiles)
  // Pictures are decoration: the list still shows if they cannot be loaded.
  const loadPictures = () =>
    getPictureFileIds()
      .then(setPictureFiles)
      .catch(() => {})

  useEffect(() => {
    if (!session) {
      setGames([])
      setLoaded(false)
      setPictureFiles({})
      return
    }
    let live = true
    const refresh = () => {
      loadPictures()
      return searchGames(finished)
        .then((list) => {
          if (!live) return
          setGames(list)
          setLoaded(true)
          fail((message) => (message === 'Could not reach the card room.' ? '' : message))
        })
        .catch((err: RequestError) => live && fail(err.status === 0 ? 'Could not reach the card room.' : err.message))
    }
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
  const register_ = modal === 'register'
  const create = modal === 'create'

  return (
    <div className="lobby">
      {session ? (
        <div className="browser" key="browser">
          <header>
            <nav>
              <strong>
                <span>♛</span> {CLUB}
              </strong>
              <div className="grow" />
              {isAdmin(session) && <button onClick={() => dialog('users')}>Users</button>}
              <button className="profileButton" title="Your profile" onClick={() => dialog('profile')}>
                <Avatar userId={session.id} name={displayName(session)} picture={pictures[session.id]} />
                <span>{displayName(session)}</span>
              </button>
              <button onClick={signOut}>Sign out</button>
            </nav>
          </header>
          <main>
            {!modal && error && <p role="alert">{error}</p>}
            <div className="tools">
              <h1>Games</h1>
              <small className="live">
                ● &nbsp; {games.length} {finished ? 'games' : 'open'}
              </small>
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
              <button className="gold" onClick={() => open('create')}>
                ＋ Create game
              </button>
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
                      <Avatar key={p.user.id} userId={p.user.id} name={displayName(p.user)} picture={pictures[p.user.id]} />
                    ))}
                  </div>
                  <b>{players.length}</b>
                  <button className="join" disabled={closed} onClick={() => open(g.id)}>
                    {closed ? 'Finished' : g.status === 'ACTIVE' || g.status === 'PAUSED' ? 'Join game' : 'Take a seat'}
                  </button>
                </article>
              )
            })}
            {loaded && !list.length && (
              <p>{games.length ? 'No games match that search.' : 'No games yet. Create one and invite the regulars.'}</p>
            )}
          </main>
        </div>
      ) : (
        <main className="titlePage" key="title">
          <img className="titleArt" src="/media/title.jpg" alt="Dogs around a card table, playing poker" />
          <div className="titleCopy">
            <small>◆ &nbsp; THE HOME GAME</small>
            <h1>{CLUB}</h1>
            <p>Deal me in.</p>
            <div className="titleActions">
              <button className="gold" onClick={() => dialog('login')}>
                Log in
              </button>
              <button className="outline" onClick={() => dialog('register')}>
                Sign up
              </button>
            </div>
            {!modal && error && <p role="alert">{error}</p>}
          </div>
        </main>
      )}
      {modal === 'profile' && session && (
        <ProfileDialog
          session={session}
          picture={pictures[session.id]}
          pictureChanged={loadPictures}
          close={() => dialog('')}
        />
      )}
      {modal === 'users' && isAdmin(session) && session && (
        <UsersDialog session={session} pictures={pictures} close={() => dialog('')} />
      )}
      {modal && modal !== 'profile' && modal !== 'users' && (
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
            <small>♛ &nbsp; {CLUB.toUpperCase()}</small>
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
