import type { UserAccount } from '../api/types'

/** The users with every word of the search somewhere in their names, login ID, email or phone, by name. */
export function matchingUsers(users: UserAccount[], query: string): UserAccount[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return users
    .filter((u) => {
      const text = [u.alias, u.name, u.id, u.email, u.phone].filter(Boolean).join('\n').toLowerCase()
      return words.every((word) => text.includes(word))
    })
    .sort((a, b) => (a.alias || a.id).localeCompare(b.alias || b.id))
}
