import bcrypt from 'bcryptjs'
import { describe, expect, it, vi } from 'vitest'
import type { Queryable } from '../../src/db.js'
import { BOOTSTRAP_LOCK_SQL, bootstrapPlatform, runBootstrap, validateBootstrapInput, type BootstrapInput } from '../../src/lib/bootstrap.js'
import { CATEGORIES } from '../../src/lib/categories.js'
import { unique } from '../helpers/fixtures.js'
import { buildTestApp, sessionCookieHeader } from '../helpers/testApp.js'
import { testDb } from '../helpers/testDb.js'

// The production bootstrap (scripts/bootstrap.ts): what a migrated, empty database needs, and
// nothing a demo seed would add. Each test runs in a rolled-back transaction, starting from the state
// a fresh production database is in: no settings row and no superadmin.

function input(overrides: Partial<BootstrapInput> = {}): BootstrapInput {
  return {
    superadminEmail: `owner-${unique()}@klnda.test`,
    superadminName: 'Client Owner',
    contactPhone: '+237699000000',
    contactEmail: 'contact@klnda.test',
    contactAddress: 'Douala',
    ...overrides,
  }
}

/** The state of a freshly migrated database, inside this test's transaction. */
async function asFreshDatabase() {
  const db = testDb()
  await db.query('DELETE FROM platform_settings')
  // Demoted rather than deleted: other rows reference them, and the transaction is rolled back.
  await db.query(`UPDATE users SET role = 'admin' WHERE role = 'superadmin'`)
  return db
}

describe('validateBootstrapInput', () => {
  it('refuses what would leave the platform unreachable or the superadmin unable to sign in', () => {
    expect(() => validateBootstrapInput(input({ superadminEmail: 'not-an-email' }))).toThrow(/SUPERADMIN_EMAIL/)
    expect(() => validateBootstrapInput(input({ superadminName: '  ' }))).toThrow(/SUPERADMIN_NAME/)
    expect(() => validateBootstrapInput(input({ contactPhone: '699000000' }))).toThrow(/CONTACT_PHONE/)
    expect(() => validateBootstrapInput(input({ contactEmail: '' }))).toThrow(/CONTACT_EMAIL/)
    expect(() => validateBootstrapInput(input({ contactAddress: '' }))).toThrow(/CONTACT_ADDRESS/)
    expect(validateBootstrapInput(input({ superadminName: ' Client Owner ' })).superadminName).toBe('Client Owner')
  })
})

describe('bootstrapPlatform', () => {
  it('creates the categories, the settings with a random code, and one superadmin that must change a temporary password', async () => {
    const db = await asFreshDatabase()
    const request = input()

    const result = await bootstrapPlatform(db, request)

    const slugs = (await db.query<{ slug: string }>('SELECT slug FROM business_categories')).rows.map((r) => r.slug)
    expect(slugs).toEqual(expect.arrayContaining(CATEGORIES.map((c) => c.slug)))

    const settings = (await db.query<{ superadmin_code_hash: string; contact_phone: string }>('SELECT * FROM platform_settings')).rows
    expect(settings).toHaveLength(1)
    expect(settings[0]!.contact_phone).toBe('+237699000000')
    // Only the hash is stored, and it is the hash of the code handed back.
    expect(settings[0]!.superadmin_code_hash).not.toContain(result.superadminCode!)
    expect(await bcrypt.compare(result.superadminCode!, settings[0]!.superadmin_code_hash)).toBe(true)

    const account = (
      await db.query<{ role: string; must_change_password: boolean; hours: number }>(
        `SELECT role, must_change_password, extract(epoch FROM temp_password_expires_at - now()) / 3600 AS hours
         FROM users WHERE email = $1`,
        [request.superadminEmail],
      )
    ).rows[0]!
    expect(account.role).toBe('superadmin')
    expect(account.must_change_password).toBe(true)
    expect(Number(account.hours)).toBeGreaterThan(71)
    expect(Number(account.hours)).toBeLessThanOrEqual(72)
    expect(result.superadmin).toMatchObject({ email: request.superadminEmail, expiresInHours: 72 })
  })

  // The control being defeated: a temporary password must not open the back office.
  it('signs the superadmin in with the temporary password, but keeps the back office shut until it is changed', async () => {
    const { app } = buildTestApp()
    const db = await asFreshDatabase()
    const request = input()
    const { superadmin } = await bootstrapPlatform(db, request)

    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: request.superadminEmail, password: superadmin!.temporaryPassword },
    })
    expect(login.statusCode).toBe(200)

    const backOffice = await app.inject({ method: 'GET', url: '/api/admin/settings', headers: { cookie: sessionCookieHeader(login) } })
    expect(backOffice.statusCode).toBe(403)
  })

  it('refuses the temporary password once it has expired', async () => {
    const { app } = buildTestApp()
    const db = await asFreshDatabase()
    const request = input()
    const { superadmin } = await bootstrapPlatform(db, request)
    await db.query(`UPDATE users SET temp_password_expires_at = now() - interval '1 minute' WHERE email = $1`, [request.superadminEmail])

    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: request.superadminEmail, password: superadmin!.temporaryPassword },
    })
    expect(login.statusCode).toBe(401)
  })

  it('creates nothing and resets nothing when run again, even with other values', async () => {
    const db = await asFreshDatabase()
    const first = input()
    await bootstrapPlatform(db, first)
    const codeHash = (await db.query<{ h: string }>('SELECT superadmin_code_hash AS h FROM platform_settings')).rows[0]!.h

    const second = await bootstrapPlatform(db, input({ contactAddress: 'Yaoundé' }))

    expect(second).toEqual({ categories: 0 })
    expect((await db.query<{ h: string; a: string }>('SELECT superadmin_code_hash AS h, contact_address AS a FROM platform_settings')).rows[0]).toEqual({
      h: codeHash,
      a: 'Douala',
    })
    expect((await db.query(`SELECT 1 FROM users WHERE role = 'superadmin'`)).rowCount).toBe(1)
  })

  it('keeps a category an admin renamed', async () => {
    const db = await asFreshDatabase()
    await bootstrapPlatform(db, input())
    await db.query(`UPDATE business_categories SET name_fr = 'Renamed' WHERE slug = 'ongles'`)

    await bootstrapPlatform(db, input())

    expect((await db.query<{ n: string }>(`SELECT name_fr AS n FROM business_categories WHERE slug = 'ongles'`)).rows[0]!.n).toBe('Renamed')
  })

  // Categories are managed in the back-office: a re-run (a superadmin code reset) must not undo it.
  it('does not bring back a category an admin deleted', async () => {
    const db = await asFreshDatabase()
    await bootstrapPlatform(db, input())
    await db.query(`DELETE FROM business_categories c WHERE slug = 'sante-dentaire' AND NOT EXISTS (SELECT 1 FROM businesses b WHERE b.category_id = c.id)`)
    const before = (await db.query('SELECT 1 FROM business_categories WHERE slug = $1', ['sante-dentaire'])).rowCount

    await bootstrapPlatform(db, input(), { resetSuperadminCode: true })

    expect((await db.query('SELECT 1 FROM business_categories WHERE slug = $1', ['sante-dentaire'])).rowCount).toBe(before)
  })

  it('writes nothing when the input is invalid', async () => {
    const db = await asFreshDatabase()
    await expect(bootstrapPlatform(db, input({ contactPhone: 'nope' }))).rejects.toThrow()
    expect((await db.query('SELECT 1 FROM platform_settings')).rowCount).toBe(0)
  })
})

describe('bootstrapPlatform — recovery and concurrency', () => {
  // Nothing else in the platform can reset the superadmin code: this is the way back if it is lost.
  it('replaces the superadmin code only when asked, and hands back the new one', async () => {
    const db = await asFreshDatabase()
    const { superadminCode: first } = await bootstrapPlatform(db, input())

    const { superadminCode: second } = await bootstrapPlatform(db, input(), { resetSuperadminCode: true })

    const hash = (await db.query<{ h: string }>('SELECT superadmin_code_hash AS h FROM platform_settings')).rows[0]!.h
    expect(second).toBeDefined()
    expect(second).not.toBe(first)
    expect(await bcrypt.compare(second!, hash)).toBe(true)
    expect(await bcrypt.compare(first!, hash)).toBe(false)
  })

  // Two runs at once must not both find no superadmin and both create one: the lock comes first.
  it('takes the bootstrap lock before reading anything', async () => {
    const statements: string[] = []
    const db = {
      async query(text: string) {
        statements.push(text)
        return { rows: [], rowCount: 0 }
      },
    } as unknown as Queryable

    await bootstrapPlatform(db, input())

    expect(statements[0]).toBe(BOOTSTRAP_LOCK_SQL)
  })
})

describe('runBootstrap — the credentials file and the commit', () => {
  /** A connection that answers everything with no rows, and can be made to fail at COMMIT. */
  function fakeClient(failAt?: 'COMMIT') {
    const statements: string[] = []
    const client = {
      async query(text: string) {
        statements.push(text)
        if (text === failAt) throw new Error('connection lost')
        return { rows: [], rowCount: 0 }
      },
    } as unknown as Queryable
    return { client, statements }
  }

  it('writes the credentials before committing, and prints no secret', async () => {
    const { client, statements } = fakeClient()
    let writtenWhen = -1
    let content = ''
    const summary = await runBootstrap(client, input(), {}, {
      write: (c) => {
        writtenWhen = statements.length
        content = c
      },
      remove: () => undefined,
    })

    expect(writtenWhen).toBeGreaterThan(0)
    expect(statements.indexOf('COMMIT')).toBe(writtenWhen)
    expect(content).toMatch(/^SUPERADMIN_CODE=.+\nSUPERADMIN_EMAIL=.+\nSUPERADMIN_TEMPORARY_PASSWORD=.+/)
    expect(summary).toEqual({ categoriesAdded: 0, settingsCreatedOrCodeReset: true, superadminCreated: true, credentialsWritten: true })
    const password = content.match(/SUPERADMIN_TEMPORARY_PASSWORD=(.+)/)![1]!
    expect(JSON.stringify(summary)).not.toContain(password)
  })

  // An existing file (wx refuses it): nothing is created, rather than an account whose only
  // password could not be written down.
  it('rolls everything back when the file cannot be written', async () => {
    const { client, statements } = fakeClient()
    const remove = vi.fn()
    const write = () => {
      throw Object.assign(new Error('EEXIST: file already exists'), { code: 'EEXIST' })
    }

    await expect(runBootstrap(client, input(), {}, { write, remove })).rejects.toThrow('EEXIST')

    expect(statements).toContain('ROLLBACK')
    expect(statements).not.toContain('COMMIT')
    expect(remove).not.toHaveBeenCalled()
  })

  it('removes the file when the commit fails, so it never holds credentials that do not exist', async () => {
    const { client, statements } = fakeClient('COMMIT')
    const remove = vi.fn()

    await expect(runBootstrap(client, input(), {}, { write: () => undefined, remove })).rejects.toThrow('connection lost')

    expect(statements).toContain('ROLLBACK')
    expect(remove).toHaveBeenCalledTimes(1)
  })
})
