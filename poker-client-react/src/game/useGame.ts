import { useCallback, useEffect, useRef, useState } from 'react'
import { pictureUrl, refreshSession } from '../api/rest'
import { GameSocket, type ConnectionStatus } from '../api/socket'
import type { GameCommand, GameEvent, Session } from '../api/types'
import { initialState, reduce, resetStreams, type GameState } from './reducer'

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
/** A command for this game: the hook fills in `gameId`. */
export type Command = DistributiveOmit<GameCommand, 'gameId'>
export type EventListener = (event: GameEvent, state: GameState) => void

export interface Connection {
  status: ConnectionStatus
  detail?: string
}

/**
 * Connects to one game and keeps its state. Joins the game the first time the
 * socket opens; after every (re)connect it asks for a fresh snapshot, since events
 * sent while the socket was down are not repeated.
 */
export function useGame(gameId: string, session: Session) {
  const [state, setState] = useState(() => initialState(gameId))
  const [connection, setConnection] = useState<Connection>({ status: 'connecting' })
  const stateRef = useRef(state)
  const socketRef = useRef<GameSocket | null>(null)
  const listeners = useRef(new Set<EventListener>())

  useEffect(() => {
    stateRef.current = initialState(gameId)
    setState(stateRef.current)
    const socket = new GameSocket(gameId, session.token, {
      onEvent(event) {
        const { state: next, commands } = reduce(stateRef.current, event)
        stateRef.current = next
        setState(next)
        for (const command of commands) socket.send(command)
        listeners.current.forEach((listener) => listener(event, next))
      },
      onOpen(firstTime) {
        stateRef.current = resetStreams(stateRef.current)
        // Join once. After a reconnect the player is still in the game, or was removed
        // from it, and an open tab should not put them back.
        if (firstTime) socket.send({ commandId: 'join-game', gameId })
        socket.send({ commandId: 'get-game-state', gameId })
        // An admin may have changed this user's roles, either before they came in from the
        // lobby or just now, for which the server drops the connection.
        refreshSession().catch(() => {})
      },
      onStatus(status, detail) {
        setConnection({ status, detail })
      },
    })
    socketRef.current = socket
    socket.connect()
    return () => {
      socket.close()
      socketRef.current = null
    }
  }, [gameId, session.token])

  const send = useCallback(
    (command: Command): boolean => socketRef.current?.send({ ...command, gameId } as GameCommand) ?? false,
    [gameId]
  )

  /** Hear every event after it has been applied: for sounds and animations. */
  const subscribe = useCallback((listener: EventListener) => {
    listeners.current.add(listener)
    return () => {
      listeners.current.delete(listener)
    }
  }, [])

  return { state, connection, send, subscribe }
}

// ---------- Profile pictures ----------

/** File ID -> object URL. A file never changes (a new picture is a new file), so each loads once. */
const pictureCache = new Map<string, Promise<string | null>>()

/** User ID -> picture URL for the users that have one and whose picture has loaded. */
export function usePictures(fileIds: Record<string, string>): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({})
  const key = JSON.stringify(fileIds)
  useEffect(() => {
    let live = true
    const entries = Object.entries(fileIds)
    Promise.all(
      entries.map(async ([userId, fileId]) => {
        let url = pictureCache.get(fileId)
        if (!url) {
          url = pictureUrl(fileId)
          pictureCache.set(fileId, url)
        }
        return [userId, await url] as const
      })
    ).then((loaded) => {
      if (!live) return
      setUrls(Object.fromEntries(loaded.filter((entry): entry is [string, string] => entry[1] != null)))
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return urls
}
