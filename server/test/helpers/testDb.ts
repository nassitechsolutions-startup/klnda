import type { PoolClient, QueryResult, QueryResultRow } from 'pg'
import { afterEach, beforeEach } from 'vitest'
import { getPool, type Queryable } from '../../src/db.js'

// Integration tests run against the real Neon database (CLAUDE.md's testing baseline: "a
// disposable test database or a throwaway Neon branch ... not mocked into meaninglessness"),
// wrapped in one transaction per test that's always rolled back — real Postgres behavior
// (unique/exclusion constraints, citext, …) without leaving any row behind.
let client: PoolClient
// Serializes savepoint brackets across concurrent callers on the *same* test connection — see
// the comment on testDb() below for why this exists.
let queryChain: Promise<unknown> = Promise.resolve()

beforeEach(async () => {
  client = await getPool().connect()
  await client.query('BEGIN')
  queryChain = Promise.resolve()
})

afterEach(async () => {
  await client.query('ROLLBACK')
  client.release()
})

let savepointCounter = 0

async function runInSavepoint<T extends QueryResultRow>(client: PoolClient, text: string, params: unknown[] | undefined): Promise<QueryResult<T>> {
  const savepoint = `sp_${savepointCounter++}`
  await client.query(`SAVEPOINT ${savepoint}`)
  try {
    const result = await client.query<T>(text, params)
    await client.query(`RELEASE SAVEPOINT ${savepoint}`)
    return result
  } catch (err) {
    await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`)
    throw err
  }
}

// In production each route handler's db.query() call gets its own connection from the pool, so
// one query failing (e.g. a unique-violation used deliberately for a 409 response) never affects
// the next one, and route handlers are free to fire several independent queries concurrently
// (Promise.all) since each lands on its own connection. Here all of a test's queries share one
// transaction for rollback-based cleanup — without a savepoint around each call, one failure
// would abort the *whole* Postgres transaction ("current transaction is aborted") and break every
// query after it. But savepoints must nest strictly (a RELEASE/ROLLBACK TO must target the most
// recently opened one still active), so concurrent calls sharing this one real connection can't
// just open their own savepoints in parallel the way separate pool connections could — queryChain
// serializes their SAVEPOINT/RELEASE brackets so a route handler's Promise.all still behaves
// correctly under test, each call still fails independently of the others.
export function testDb(): Queryable {
  // Snapshot the client that's active *now*, not the shared `let` binding: a query still
  // in flight from a slow/hung test must keep talking to the connection it started on, never to
  // whatever the next test's beforeEach has since reassigned `client` to.
  const activeClient = client
  return {
    query<T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]): Promise<QueryResult<T>> {
      const runNext = () => runInSavepoint<T>(activeClient, text, params)
      const scheduled = queryChain.then(runNext, runNext)
      queryChain = scheduled.then(
        () => undefined,
        () => undefined,
      )
      return scheduled
    },
  }
}
