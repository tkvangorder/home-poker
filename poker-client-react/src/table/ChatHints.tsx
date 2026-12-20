import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { addHints, HINT_LIFE, liveHints, type ChatHint } from '../game/chatHints'
import type { LogEntry } from '../game/reducer'

/**
 * The last few chat messages, shown above the Chat button for a few seconds each.
 * Only messages that arrive while the table is open are shown. `quiet` keeps track of
 * what has arrived without showing it, for when the chat itself is on screen.
 * The text is rendered as plain text: chat is relayed as typed and is not trusted.
 */
export function ChatHints({
  log,
  names,
  me,
  quiet,
}: {
  log: LogEntry[]
  names: Record<string, string>
  me: string
  quiet: boolean
}) {
  const [hints, setHints] = useState<ChatHint[]>([])
  const seen = useRef(log.length ? log[log.length - 1].id : 0)

  useEffect(() => {
    const arrived = log.filter((e) => e.id > seen.current)
    if (!arrived.length) return
    seen.current = arrived[arrived.length - 1].id
    if (!quiet) setHints((current) => addHints(current, arrived, Date.now()))
  }, [log, quiet])

  // The chat came on screen: what was hinted is now there to read.
  useEffect(() => {
    if (quiet) setHints([])
  }, [quiet])

  // Drop each hint when its time is up.
  useEffect(() => {
    if (!hints.length) return
    const next = Math.min(...hints.map((h) => h.expires))
    const timer = setTimeout(() => setHints((current) => liveHints(current, Date.now())), Math.max(0, next - Date.now()) + 20)
    return () => clearTimeout(timer)
  }, [hints])

  if (quiet || !hints.length) return null
  return (
    <div className="chatHints" role="log" aria-label="Recent chat">
      {hints.map((hint) => (
        <p key={hint.id} style={{ '--life': HINT_LIFE + 'ms' } as CSSProperties}>
          <span>
            <b>{hint.senderId === me ? 'You' : (names[hint.senderId] ?? hint.senderId)}</b>
            {hint.text}
          </span>
        </p>
      ))}
    </div>
  )
}
