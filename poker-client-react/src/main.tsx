import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { currentSession, onSessionChange, refreshSession } from './api/rest'
import type { Session } from './api/types'
import { Lobby } from './lobby/Lobby'
import { TableView } from './table/Table'
import './styles/base.css'

/** `/game/{id}` is a table; anything else is the lobby. */
function gameFromPath(path: string): string | null {
  const match = /^\/game\/([^/]+)\/?$/.exec(path)
  return match ? decodeURIComponent(match[1]) : null
}

function App() {
  const [session, setSession] = useState<Session | null>(currentSession)
  const [path, setPath] = useState(location.pathname)
  useEffect(() => onSessionChange(setSession), [])
  // The page may have been closed for days: see whether the user's roles have changed.
  useEffect(() => void refreshSession().catch(() => {}), [])
  useEffect(() => {
    const pop = () => setPath(location.pathname)
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [])
  const go = (next: string) => {
    if (next !== location.pathname) history.pushState(null, '', next)
    setPath(next)
  }
  const gameId = gameFromPath(path)
  if (gameId && session) {
    return <TableView key={gameId + session.id} gameId={gameId} session={session} onLeave={() => go('/')} />
  }
  return <Lobby session={session} pendingGame={gameId} enter={(id) => go('/game/' + encodeURIComponent(id))} />
}

createRoot(document.getElementById('root')!).render(<App />)
