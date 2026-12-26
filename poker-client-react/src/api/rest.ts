import type {
  CashGameConfiguration,
  CashGameDetails,
  GameStatus,
  RegisterUserRequest,
  Session,
  User,
  UserAccount,
} from './types'

/**
 * Same-origin REST calls. In development Vite forwards these paths to the poker
 * server (see vite.config.ts), so the client never names the server's address.
 */

const SESSION_KEY = 'pokerReact.session'
const listeners = new Set<(session: Session | null) => void>()

export function currentSession(): Session | null {
  try {
    const saved = localStorage.getItem(SESSION_KEY)
    const session = saved ? (JSON.parse(saved) as Session) : null
    return session?.token && session.id ? session : null
  } catch {
    return null
  }
}

function setSession(session: Session | null) {
  try {
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session))
    else localStorage.removeItem(SESSION_KEY)
  } catch {
    // Private mode or full storage: the session lasts until the page closes.
  }
  listeners.forEach((listener) => listener(session))
}

export function onSessionChange(listener: (session: Session | null) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function signOut() {
  setSession(null)
}

export function isAdmin(user: User | null | undefined): boolean {
  return user?.roles?.includes('ADMIN') ?? false
}

export function displayName(user: User | null | undefined): string {
  return user?.alias || user?.name || user?.id || 'Player'
}

/** A request the server turned down. `message` is the server's reason, safe to show. */
export class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {}
  const token = currentSession()?.token
  if (token) headers.Authorization = 'Bearer ' + token
  // A form (a file upload) sets its own content type, boundary included.
  const form = body instanceof FormData
  if (body !== undefined && !form) headers['Content-Type'] = 'application/json'
  let response: Response
  try {
    response = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
      cache: 'no-store',
    })
  } catch {
    throw new RequestError(0, 'Could not reach the card room. Is the server running?')
  }
  if (!response.ok) {
    let message = response.statusText || 'Request failed'
    try {
      const error = await response.json()
      if (typeof error?.message === 'string' && error.message) message = error.message
    } catch {
      // Not JSON: keep the status text.
    }
    // An expired or refused token: start over from the sign-in screen.
    if ((response.status === 401 || response.status === 403) && token && !path.startsWith('/auth/')) {
      setSession(null)
      message = 'Your session has expired. Please sign in again.'
    }
    throw new RequestError(response.status, message)
  }
  const text = await response.text()
  return (text ? JSON.parse(text) : undefined) as T
}

interface AuthResponse {
  user: User
  token: string
}

export async function login(loginId: string, password: string): Promise<Session> {
  const { user, token } = await request<AuthResponse>('POST', '/auth/login', { loginId, password })
  const session = { ...user, token }
  setSession(session)
  return session
}

export async function register(details: RegisterUserRequest): Promise<Session> {
  const { user, token } = await request<AuthResponse>('POST', '/auth/register', details)
  const session = { ...user, token }
  setSession(session)
  return session
}

/** What a user may change about themselves. The login ID never changes. */
export interface ProfileUpdate {
  name: string
  alias: string
  email: string
  phone: string
}

/** Saves the signed-in user's details and carries them into the session. */
export async function updateProfile(update: ProfileUpdate): Promise<Session> {
  const current = currentSession()
  if (!current) throw new RequestError(401, 'Please sign in again.')
  const user = await request<User>('POST', `/users/${encodeURIComponent(current.id)}/update`, update)
  const session = { ...current, ...user, token: current.token }
  setSession(session)
  return session
}

/**
 * Brings the saved session up to date with the server, as an admin may have changed the user's
 * roles since they signed in. A user who has been locked is signed out by the refusal.
 */
export async function refreshSession(): Promise<void> {
  const before = currentSession()
  if (!before) return
  const user = await request<User>('GET', '/users/me')
  // Signed out, or in as someone else, while waiting: leave that alone.
  const current = currentSession()
  if (current?.token !== before.token) return
  const session = { ...current, ...user, token: current.token }
  if (JSON.stringify(session) !== JSON.stringify(current)) setSession(session)
}

/** Everyone registered with the server. Admins only, like the changes below. */
export function findUsers(): Promise<UserAccount[]> {
  return request('POST', '/users')
}

export function setAdmin(userId: string, admin: boolean): Promise<UserAccount> {
  return request(admin ? 'PUT' : 'DELETE', `/users/${encodeURIComponent(userId)}/admin`)
}

export function setLocked(userId: string, locked: boolean): Promise<UserAccount> {
  return request(locked ? 'PUT' : 'DELETE', `/users/${encodeURIComponent(userId)}/lock`)
}

/** For good. Refused while the user is in a game that has not finished. */
export function deleteUser(userId: string): Promise<void> {
  return request('DELETE', `/users/${encodeURIComponent(userId)}`)
}

export function changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
  return request('POST', `/users/${encodeURIComponent(userId)}/password`, { userChallenge: currentPassword, newPassword })
}

/** Uploads a profile picture; answers with the ID of the new picture file. */
export async function setPicture(userId: string, picture: Blob): Promise<string> {
  const form = new FormData()
  form.append('file', picture, 'picture.jpg')
  const { fileId } = await request<{ fileId: string }>('PUT', `/users/${encodeURIComponent(userId)}/picture`, form)
  return fileId
}

export function removePicture(userId: string): Promise<void> {
  return request('DELETE', `/users/${encodeURIComponent(userId)}/picture`)
}

const OPEN_STATUSES: GameStatus[] = ['SCHEDULED', 'SEATING', 'ACTIVE', 'BALANCING', 'PAUSED']

export function searchGames(includeCompleted = false): Promise<CashGameDetails[]> {
  return request('POST', '/cash-games/search', includeCompleted ? {} : { statuses: OPEN_STATUSES })
}

export function getGame(gameId: string): Promise<CashGameDetails> {
  return request('GET', '/cash-games/' + encodeURIComponent(gameId))
}

export function createGame(configuration: CashGameConfiguration): Promise<CashGameDetails> {
  return request('POST', '/cash-games', configuration)
}

export function deleteGame(gameId: string): Promise<void> {
  return request('DELETE', '/cash-games/' + encodeURIComponent(gameId))
}

/** User ID -> file ID of their profile picture, for every user who has one. */
export function getPictureFileIds(): Promise<Record<string, string>> {
  return request('GET', '/users/pictures')
}

/** The uploaded file behind a profile picture, as an object URL; null if it cannot be loaded. */
export async function pictureUrl(fileId: string): Promise<string | null> {
  const token = currentSession()?.token
  try {
    const response = await fetch('/files/' + encodeURIComponent(fileId), {
      headers: token ? { Authorization: 'Bearer ' + token } : {},
    })
    if (!response.ok) return null
    const blob = await response.blob()
    return blob.size ? URL.createObjectURL(blob) : null
  } catch {
    return null
  }
}
