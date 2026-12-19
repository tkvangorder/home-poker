import type { GameCommand, GameEvent } from './types'

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'closed'

/** The server closed the socket because this client broke a rule (1008) or sent too much (1009). */
const FINAL_CLOSE_CODES = [1008, 1009]
/** About two minutes of retries: as long as the server holds a disconnected player's seat. */
const MAX_RETRIES = 25
const MAX_RETRY_DELAY_MS = 5000

export interface GameSocketHandlers {
  onEvent(event: GameEvent): void
  /** `firstTime` is true for the first successful connection only. */
  onOpen(firstTime: boolean): void
  onStatus(status: ConnectionStatus, detail?: string): void
}

/**
 * One game's WebSocket. Reconnects with a growing delay after any close but a
 * final one. Commands are sent only while the socket is open and never queued:
 * a fold meant for one hand must not land in the next one after a reconnect.
 */
export class GameSocket {
  private socket: WebSocket | null = null
  private retries = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private stopped = false
  private everOpened = false

  constructor(
    private readonly gameId: string,
    private readonly token: string,
    private readonly handlers: GameSocketHandlers
  ) {}

  connect() {
    this.stopped = false
    this.open()
  }

  send(command: GameCommand): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false
    this.socket.send(JSON.stringify(command))
    return true
  }

  close() {
    this.stopped = true
    clearTimeout(this.timer)
    const socket = this.socket
    this.socket = null
    socket?.close(1000)
    this.handlers.onStatus('closed')
  }

  private open() {
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
    const url = `${scheme}://${location.host}/ws/games/${encodeURIComponent(this.gameId)}?token=${encodeURIComponent(this.token)}`
    this.handlers.onStatus(this.everOpened ? 'reconnecting' : 'connecting')
    const socket = new WebSocket(url)
    this.socket = socket
    socket.onopen = () => {
      if (this.socket !== socket) return
      this.retries = 0
      const first = !this.everOpened
      this.everOpened = true
      this.handlers.onStatus('connected')
      this.handlers.onOpen(first)
    }
    socket.onmessage = (message) => {
      if (this.socket !== socket) return
      let event: GameEvent
      try {
        event = JSON.parse(message.data)
      } catch {
        return
      }
      this.handlers.onEvent(event)
    }
    socket.onclose = (close) => {
      if (this.socket !== socket || this.stopped) return
      this.socket = null
      if (FINAL_CLOSE_CODES.includes(close.code)) {
        this.handlers.onStatus('closed', 'The server closed the connection (' + close.code + ').')
        return
      }
      if (this.retries >= MAX_RETRIES) {
        this.handlers.onStatus('closed', 'Lost the connection to the card room.')
        return
      }
      this.retries++
      const delay = Math.min(1000 * 2 ** (this.retries - 1), MAX_RETRY_DELAY_MS)
      this.handlers.onStatus('reconnecting')
      this.timer = setTimeout(() => this.open(), delay)
    }
  }
}
