import { useEffect, useRef, useState } from 'react'
import { deleteUser, findUsers, refreshSession, RequestError, setAdmin, setLocked } from '../api/rest'
import type { Session, UserAccount } from '../api/types'
import { Avatar } from '../table/ui'
import { matchingUsers } from './matchingUsers'
import '../styles/users.css'

type Change = 'admin' | 'lock' | 'delete'

const reason = (err: unknown) => (err instanceof RequestError ? err.message : 'Something went wrong. Please try again.')

/**
 * Everyone registered with the club, for admins: find a user, make or unmake them an admin, lock or
 * unlock their account, or delete it. The admins in the server's configuration are listed but cannot be changed.
 */
export function UsersDialog({
  session,
  pictures,
  close,
}: {
  session: Session
  pictures: Record<string, string>
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [users, setUsers] = useState<UserAccount[] | null>(null)
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // The change waiting for a second press.
  const [asking, ask] = useState<{ userId: string; change: Change } | null>(null)

  useEffect(() => {
    dialog.current?.showModal()
    findUsers()
      .then(setUsers)
      .catch((err) => setError(reason(err)))
  }, [])

  async function apply(user: UserAccount, change: Change) {
    setBusy(true)
    setError('')
    try {
      if (change === 'delete') {
        await deleteUser(user.id)
        setUsers((all) => all?.filter((u) => u.id !== user.id) ?? null)
      } else {
        const changed =
          change === 'admin' ? await setAdmin(user.id, !isAdmin(user)) : await setLocked(user.id, !user.locked)
        setUsers((all) => all?.map((u) => (u.id === changed.id ? changed : u)) ?? null)
      }
      // Giving up one's own role closes this list; locking or deleting oneself signs out.
      if (user.id === session.id) await refreshSession()
    } catch (err) {
      setError(reason(err))
    } finally {
      ask(null)
      setBusy(false)
    }
  }

  const shown = matchingUsers(users ?? [], query)
  return (
    <dialog
      className="users"
      ref={dialog}
      aria-label="Users"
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
          ✕
        </button>
        <h2>Users</h2>
        <input
          type="search"
          autoFocus
          placeholder="Search by name, login ID, email or phone"
          aria-label="Search users"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {error && <p role="alert">{error}</p>}
        {!users && !error && <p>Loading…</p>}
        {users && shown.length === 0 && <p>No users match that search.</p>}
        <ul>
          {shown.map((user) => {
            const admin = isAdmin(user)
            const name = user.alias || user.name || user.id
            const asked = asking?.userId === user.id ? asking.change : null
            return (
              <li key={user.id} className={user.locked ? 'locked' : ''}>
                <Avatar userId={user.id} name={name} picture={pictures[user.id]} />
                <div className="who">
                  <b>{name}</b>
                  {user.id === session.id && <i>You</i>}
                  {admin && <i className="admin">Admin</i>}
                  {user.locked && <i className="lock">Locked</i>}
                  <span>{[user.name !== name && user.name, user.id].filter(Boolean).join(' · ')}</span>
                </div>
                <div className="contact">
                  <span>{user.email || '–'}</span>
                  <span>{user.phone || '–'}</span>
                </div>
                <div className="actions">
                  {user.configuredAdmin ? (
                    <small>Set on the server</small>
                  ) : asked ? (
                    <>
                      <button className="confirm" autoFocus disabled={busy} onClick={() => apply(user, asked)}>
                        {asked === 'delete'
                          ? 'Delete ' + name + ' for good?'
                          : asked === 'lock'
                            ? 'Lock ' + name + '?'
                            : admin
                              ? 'Revoke admin?'
                              : 'Make admin?'}
                      </button>
                      <button disabled={busy} onClick={() => ask(null)}>
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button disabled={busy} onClick={() => ask({ userId: user.id, change: 'admin' })}>
                        {admin ? 'Revoke admin' : 'Make admin'}
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => (user.locked ? apply(user, 'lock') : ask({ userId: user.id, change: 'lock' }))}
                      >
                        {user.locked ? 'Unlock' : 'Lock'}
                      </button>
                      <button disabled={busy} onClick={() => ask({ userId: user.id, change: 'delete' })}>
                        Delete
                      </button>
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </dialog>
  )
}

const isAdmin = (user: UserAccount) => user.roles.includes('ADMIN')
