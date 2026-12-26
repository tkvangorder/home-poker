import { describe, expect, it } from 'vitest'
import type { UserAccount } from '../api/types'
import { matchingUsers } from './matchingUsers'

const user = (id: string, alias: string, name: string, phone = '555'): UserAccount => ({
  id,
  alias,
  name,
  email: id + '@example.com',
  phone,
  roles: ['USER'],
  locked: false,
  configuredAdmin: false,
})

describe('matchingUsers', () => {
  const users = [user('zed', 'Zed', 'Zed Jones'), user('al', 'Ace', 'Alan Smith', '123 4567')]
  const ids = (query: string) => matchingUsers(users, query).map((u) => u.id)

  it('lists everyone by table name when there is no search', () => {
    expect(ids(' ')).toEqual(['al', 'zed'])
  })

  it('looks in the names, login ID, email and phone, and needs every word', () => {
    expect(ids('ACE')).toEqual(['al'])
    expect(ids('smith alan')).toEqual(['al'])
    expect(ids('zed@example')).toEqual(['zed'])
    expect(ids('4567')).toEqual(['al'])
    expect(ids('alan jones')).toEqual([])
  })
})
