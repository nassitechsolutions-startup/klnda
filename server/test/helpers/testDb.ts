import type { PoolClient, QueryResult, QueryResultRow } from 'pg'
import { afterEach, beforeEach } from 'vitest'
import { getPool, type Queryable } from '../../src/db.js'

// Integration tests run against the real Neon database (CLAUDE.md's testing baseline: "a
// disposable test database or a throwaway Neon branch ... not mocked into meaninglessness"),
// wrapped in one transaction per test that's always rolled back — real Postgres behavior
// (unique/exclusion constraints, citext, …) without leaving any row behind.
let client: PoolClient

beforeEach(async () => {
  client = await getPool().connect()
  await client.query('BEGIN')
})

afterEach(async () => {
  await client.query('ROLLBACK')
  client.release()
})

let savepointCounter = 0

// In production each route handler's db.query() call gets its own connection from the pool, so
// one query failing (e.g. a unique-violation used deliberately for a 409 response) never affects
// the next one. Here all of a test's queries share one transaction for rollback-based cleanup —
// without this wrapper, that same failure would abort the *whole* Postgres transaction ("current
// transaction is aborted") and break every query after it. A savepoint around each call restores
// the real behavior: one query's failure stays local to that query.
export function testDb(): Queryable {
  // Snapshot the client that's active *now*, not the shared `let` binding: a query still
  // in flight from a slow/hung test must keep talking to the connection it started on, never to
  // whatever the next test's beforeEach has since reassigned `client` to.
  const activeClient = client
  return {
    async query<T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]): Promise<QueryResult<T>> {
      const savepoint = `sp_${savepointCounter++}`
      await activeClient.query(`SAVEPOINT ${savepoint}`)
      try {
        const result = await activeClient.query<T>(text, params)
        await activeClient.query(`RELEASE SAVEPOINT ${savepoint}`)
        return result
      } catch (err) {
        await activeClient.query(`ROLLBACK TO SAVEPOINT ${savepoint}`)
        throw err
      }
    },
  }
}
