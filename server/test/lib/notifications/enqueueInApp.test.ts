import { describe, expect, it } from 'vitest'
import type { Queryable } from '../../../src/db.js'
import { enqueue } from '../../../src/lib/notifications/queue.js'

/**
 * A database that answers like the pool in production (each statement on its own) and fails the
 * bell's insert: what a missing table, a lock timeout or a lost connection on that one statement
 * would do.
 */
function databaseWithBrokenBell() {
  const statements: string[] = []
  const db = {
    async query(text: string) {
      statements.push(text)
      if (text.includes('in_app_notifications')) throw new Error('relation "in_app_notifications" does not exist')
      if (text.includes('FROM notification_preferences')) return { rows: [], rowCount: 0 }
      if (text.includes('INSERT INTO notifications')) return { rows: [{ id: `n${statements.length}` }], rowCount: 1 }
      return { rows: [], rowCount: 0 }
    },
  } as unknown as Queryable
  return { db, statements }
}

// Review finding: the bell was written first and its failure threw out of enqueue, so the WhatsApp
// and e-mail for the event were never queued (an owner cut off without being told).
describe('enqueue and the bell', () => {
  it('queues the WhatsApp and e-mail messages even when the bell row cannot be written', async () => {
    const { db, statements } = databaseWithBrokenBell()

    const queued = await enqueue(db, {
      templateKey: 'sub_access_cut',
      logicalKey: 'sub:s1:access_cut',
      recipientUserId: 'u1',
      addresses: { whatsapp: '+237699000001', email: 'owner@klnda.test' },
      locale: 'fr',
    })

    expect(queued.map((n) => n.channel).sort()).toEqual(['email', 'whatsapp'])
    const firstBell = statements.findIndex((s) => s.includes('in_app_notifications'))
    const lastMessage = statements.map((s) => s.includes('INSERT INTO notifications')).lastIndexOf(true)
    expect(lastMessage).toBeLessThan(firstBell)
  })
})
