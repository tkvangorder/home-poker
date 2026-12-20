import { useEffect, useRef, useState, type FormEvent } from 'react'
import { changePassword, displayName, removePicture, RequestError, setPicture, updateProfile } from '../api/rest'
import type { Session } from '../api/types'
import { Avatar } from '../table/ui'
import { squarePicture } from './squarePicture'
import '../styles/profile.css'

const reason = (err: unknown) =>
  err instanceof RequestError || err instanceof Error ? err.message : 'Something went wrong. Please try again.'

/**
 * The signed-in player's own profile: picture, details and password. Opened from the
 * game browser and from the table. Each part saves on its own, so a mistake in one
 * does not hold up another.
 */
export function ProfileDialog({
  session,
  picture,
  pictureChanged,
  close,
}: {
  session: Session
  /** The player's current picture, if they have one and it has loaded. */
  picture: string | undefined
  /** Called after the picture was set or removed, so the caller can load it again. */
  pictureChanged: () => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const chooser = useRef<HTMLInputElement>(null)
  // What this dialog did to the picture, shown until the caller has loaded the change:
  // a URL for a new one, null for removed, undefined for untouched.
  const [preview, setPreview] = useState<string | null | undefined>(undefined)
  const [busy, setBusy] = useState('')
  const [notes, setNotes] = useState<Record<string, { ok: boolean; text: string }>>({})
  const note = (part: string, ok: boolean, text: string) => setNotes((all) => ({ ...all, [part]: { ok, text } }))

  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview])

  async function run(part: string, done: string, work: () => Promise<unknown>): Promise<boolean> {
    setBusy(part)
    try {
      await work()
      note(part, true, done)
      return true
    } catch (err) {
      note(part, false, reason(err))
      return false
    } finally {
      setBusy('')
    }
  }

  async function choosePicture(file: File | undefined) {
    if (!file) return
    await run('picture', 'Picture saved.', async () => {
      const square = await squarePicture(file)
      await setPicture(session.id, square)
      setPreview(URL.createObjectURL(square))
      pictureChanged()
    })
    if (chooser.current) chooser.current.value = ''
  }
  const dropPicture = () =>
    run('picture', 'Picture removed.', async () => {
      await removePicture(session.id)
      setPreview(null)
      pictureChanged()
    })

  function saveDetails(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    const name = data.name.trim()
    run('details', 'Details saved.', () =>
      updateProfile({ name, alias: data.alias.trim() || name, email: data.email.trim(), phone: data.phone.trim() })
    )
  }

  async function savePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const data = Object.fromEntries(new FormData(form)) as Record<string, string>
    if (data.next !== data.confirm) return note('password', false, 'The new passwords do not match.')
    const changed = await run('password', 'Password changed.', () => changePassword(session.id, data.current, data.next))
    if (changed) form.reset()
  }

  const shown = preview === undefined ? picture : (preview ?? undefined)
  const status = (part: string) =>
    notes[part] && (
      <p role={notes[part].ok ? 'status' : 'alert'} className={notes[part].ok ? 'saved' : ''}>
        {notes[part].text}
      </p>
    )

  return (
    <dialog
      className="profile"
      ref={dialog}
      aria-label="Your profile"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <div>
        <button type="button" className="close" aria-label="Close" onClick={close}>
          ✕
        </button>
        <small>♛ &nbsp; YOUR PROFILE</small>
        <h2>{displayName(session)}</h2>

        <section className="profilePicture">
          <Avatar userId={session.id} name={displayName(session)} picture={shown} />
          <div>
            <input
              ref={chooser}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => choosePicture(e.target.files?.[0])}
            />
            <button type="button" className="outline" disabled={!!busy} onClick={() => chooser.current?.click()}>
              {shown ? 'Change picture' : 'Add a picture'}
            </button>
            {shown && (
              <button type="button" disabled={!!busy} onClick={dropPicture}>
                Remove
              </button>
            )}
            {status('picture') ?? <p>Shown at your seat. It is cropped to a square.</p>}
          </div>
        </section>

        <form onSubmit={saveDetails}>
          <h3>Details</h3>
          <div className="seatFields">
            <label>
              Login ID
              <input value={session.id} readOnly disabled />
            </label>
            <label>
              Table name
              <input name="alias" maxLength={20} defaultValue={session.alias ?? ''} placeholder="Shown at the table" />
            </label>
          </div>
          <label>
            Full name
            <input name="name" required autoComplete="name" defaultValue={session.name ?? ''} />
          </label>
          <div className="seatFields">
            <label>
              Email
              <input name="email" type="email" required autoComplete="email" defaultValue={session.email ?? ''} />
            </label>
            <label>
              Phone
              <input name="phone" type="tel" required autoComplete="tel" defaultValue={session.phone ?? ''} />
            </label>
          </div>
          {status('details') ?? <p>Only you and the admins see your email and phone.</p>}
          <button className="gold" disabled={!!busy}>
            Save details
          </button>
        </form>

        <form onSubmit={savePassword}>
          <h3>Password</h3>
          <label>
            Current password
            <input type="password" name="current" required autoComplete="current-password" />
          </label>
          <div className="seatFields">
            <label>
              New password
              <input type="password" name="next" required autoComplete="new-password" />
            </label>
            <label>
              Confirm
              <input type="password" name="confirm" required autoComplete="new-password" />
            </label>
          </div>
          {status('password')}
          <button className="outline" disabled={!!busy}>
            Change password
          </button>
        </form>
      </div>
    </dialog>
  )
}
