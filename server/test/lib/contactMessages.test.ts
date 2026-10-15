import { describe, expect, it } from 'vitest'
import {
  canTransition,
  contactMessageView,
  isOverPublicLimit,
  PUBLIC_SUBMISSIONS_PER_WINDOW,
  type ContactMessageStatus,
} from '../../src/lib/contactMessages.js'

describe('canTransition', () => {
  // §13.3 has the admin open a message to mark it read. Letting `read` apply to a handled message
  // would drag it back into the unhandled pile the moment someone reopened it to check something.
  it('only moves to read from new', () => {
    expect(canTransition('new', 'read')).toBe(true)
    expect(canTransition('read', 'read')).toBe(false)
    expect(canTransition('done', 'read')).toBe(false)
  })

  // Reachable from anywhere, including from itself, so a double click is harmless rather than an
  // error the admin has to interpret.
  it.each(['new', 'read', 'done'] as ContactMessageStatus[])('allows done from %s', (from) => {
    expect(canTransition(from, 'done')).toBe(true)
  })
})

describe('isOverPublicLimit', () => {
  it('allows submissions below the ceiling', () => {
    expect(isOverPublicLimit(0)).toBe(false)
    expect(isOverPublicLimit(PUBLIC_SUBMISSIONS_PER_WINDOW - 1)).toBe(false)
  })

  // The ceiling is reached, not exceeded: the fifth submission in the window is the last allowed,
  // so a count already at five means this one is refused.
  it('refuses once the ceiling is reached', () => {
    expect(isOverPublicLimit(PUBLIC_SUBMISSIONS_PER_WINDOW)).toBe(true)
    expect(isOverPublicLimit(PUBLIC_SUBMISSIONS_PER_WINDOW + 10)).toBe(true)
  })
})

describe('contactMessageView', () => {
  const row = {
    id: 'm1',
    name: 'Aline Mbarga',
    email: 'aline@exemple.cm',
    body: 'Bonjour,\nune question.',
    status: 'new' as const,
    received_at: new Date('2026-07-14T09:30:00.000Z'),
  }

  it('serialises the row the back-office renders', () => {
    expect(contactMessageView(row)).toEqual({
      id: 'm1',
      name: 'Aline Mbarga',
      email: 'aline@exemple.cm',
      body: 'Bonjour,\nune question.',
      status: 'new',
      receivedAt: '2026-07-14T09:30:00.000Z',
    })
  })

  // source_ip and user_agent are stored for abuse handling (§5.7) and are not part of answering
  // a support message, so they stay out of the payload the back-office receives.
  it('does not carry the source address or user agent', () => {
    const serialised = JSON.stringify(contactMessageView(row))

    expect(serialised).not.toMatch(/source_ip|sourceIp|user_agent|userAgent/)
  })
})
