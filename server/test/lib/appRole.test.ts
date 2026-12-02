import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { Pool } from 'pg'
import { createPool, getPool } from '../../src/db.js'
import { appRoleGrantStatements, assertRoleName, connectionStringFor, upsertRoleStatement } from '../../src/lib/appRole.js'

// Production runs the API as a role that can read and write rows and nothing else (ASVS V13). These
// tests create such a role on the real test database, sign in AS that role, and try what an attacker
// with its connection string would try first.

describe('role names and statements', () => {
  it('refuses a role name that could break out of the quoted identifier', () => {
    expect(() => assertRoleName('klnda_app"; DROP TABLE users; --')).toThrow()
    expect(() => assertRoleName('Klnda')).toThrow()
    expect(() => assertRoleName('')).toThrow()
    expect(() => appRoleGrantStatements('x y')).toThrow()
    expect(assertRoleName('klnda_app')).toBe('klnda_app')
  })

  it('refuses a password that could close the SQL literal it is written into', () => {
    const password = randomBytes(32).toString('base64url')
    expect(() => upsertRoleStatement('klnda_app', "x' SUPERUSER '" + password, false)).toThrow()
    expect(() => upsertRoleStatement('klnda_app', 'short', false)).toThrow()
    expect(upsertRoleStatement('klnda_app', password, false)).toMatch(/^CREATE ROLE "klnda_app" WITH LOGIN NOSUPERUSER /)
    // Rotation names the password only: a non-superuser owner (Neon's) may not even name SUPERUSER.
    expect(upsertRoleStatement('klnda_app', password, true)).toBe(`ALTER ROLE "klnda_app" WITH PASSWORD '${password}'`)
  })

  it('swaps only the credentials into the connection string', () => {
    const url = connectionStringFor('postgresql://owner:secret@ep-x.neon.tech/neondb?sslmode=verify-full', 'klnda_app', 'p4ss')
    expect(url).toBe('postgresql://klnda_app:p4ss@ep-x.neon.tech/neondb?sslmode=verify-full')
  })
})

describe('the API role on a real database', () => {
  async function withRole(run: (asRole: Pool, role: string, password: string) => Promise<void>) {
    const role = `klnda_test_${randomBytes(4).toString('hex')}`
    const password = randomBytes(32).toString('base64url')
    const owner = getPool()
    // Committed, not inside a rolled-back test transaction: the role has to sign in on its own
    // connection, which only sees what is committed. Removed in the finally block.
    await owner.query(upsertRoleStatement(role, password, false))
    let asRole: Pool | undefined
    try {
      asRole = createPool(connectionStringFor(process.env.DATABASE_URL!, role, password), false)
      for (const statement of appRoleGrantStatements(role)) await owner.query(statement)
      // Applied twice: scripts/migrate.ts re-applies the grants after every run.
      for (const statement of appRoleGrantStatements(role)) await owner.query(statement)
      await run(asRole, role, password)
    } finally {
      await asRole?.end()
      await owner.query(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM "${role}"`)
      await owner.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM "${role}"`)
      await owner.query(`REVOKE ALL ON SCHEMA public FROM "${role}"`)
      await owner.query(`DROP ROLE "${role}"`)
    }
  }

  /** The SQLSTATE a statement fails with, run in a transaction that is always rolled back. */
  async function refusal(pool: Pool, sql: string): Promise<string | undefined> {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(sql)
      return undefined
    } catch (err) {
      return (err as { code?: string }).code
    } finally {
      await client.query('ROLLBACK')
      client.release()
    }
  }

  it('signs in, and reads, writes and numbers rows', async () => {
    await withRole(async (asRole) => {
      expect(await refusal(asRole, 'SELECT count(*) FROM users')).toBeUndefined()
      expect(
        await refusal(asRole, `INSERT INTO business_categories (slug, name_fr, name_en, icon, position) VALUES ('test-${Date.now()}', 'T', 'T', 'x', 99)`),
      ).toBeUndefined()
      expect(await refusal(asRole, `UPDATE platform_settings SET maintenance_message = maintenance_message`)).toBeUndefined()
      expect(await refusal(asRole, 'DELETE FROM sessions WHERE false')).toBeUndefined()
      expect(await refusal(asRole, "SELECT nextval('appointments_public_ref_seq')")).toBeUndefined()
    })
  })

  // 42501 is insufficient_privilege: refused by the grants, not failing for some other reason.
  it('cannot change, empty or drop the schema, nor touch the migration ledger', async () => {
    await withRole(async (asRole, role) => {
      expect(await refusal(asRole, 'DROP TABLE users')).toBe('42501')
      expect(await refusal(asRole, 'TRUNCATE sessions')).toBe('42501')
      expect(await refusal(asRole, 'ALTER TABLE users ADD COLUMN pwned text')).toBe('42501')
      expect(await refusal(asRole, 'CREATE TABLE pwned (id int)')).toBe('42501')
      expect(await refusal(asRole, 'CREATE FUNCTION pwned() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$')).toBe('42501')
      expect(await refusal(asRole, "INSERT INTO schema_migrations (filename) VALUES ('9999_pwned.sql')")).toBe('42501')
      expect(await refusal(asRole, "DELETE FROM schema_migrations WHERE filename = '0001_extensions_and_types.sql'")).toBe('42501')
      expect(await refusal(asRole, 'CREATE TEMP TABLE pwned (id int)')).toBe('42501')
      // Nor hand itself more power.
      expect(await refusal(asRole, `ALTER ROLE "${role}" CREATEROLE`)).toBe('42501')
      expect(await refusal(asRole, `ALTER ROLE "${role}" SUPERUSER`)).toBe('42501')
    })
  })

  it('cannot sign in with a wrong password', async () => {
    await withRole(async (_asRole, role) => {
      const wrong = createPool(connectionStringFor(process.env.DATABASE_URL!, role, 'wrong-password'), false)
      try {
        await expect(wrong.query('SELECT 1')).rejects.toMatchObject({ code: '28P01' })
      } finally {
        await wrong.end()
      }
    })
  })

  it('can add to the audit trails, never rewrite or erase them', async () => {
    await withRole(async (asRole) => {
      expect(await refusal(asRole, 'SELECT count(*) FROM moderation_log')).toBeUndefined()
      expect(await refusal(asRole, 'DELETE FROM moderation_log')).toBe('42501')
      expect(await refusal(asRole, "UPDATE moderation_log SET reason = 'rewritten'")).toBe('42501')
      expect(await refusal(asRole, 'DELETE FROM platform_settings_history')).toBe('42501')
      expect(await refusal(asRole, 'DELETE FROM appointment_events')).toBe('42501')
      expect(await refusal(asRole, 'UPDATE appointment_events SET created_at = created_at')).toBe('42501')
    })
  })

  // The review's finding: rotating sent the creation attributes again, which Postgres 16+ refuses
  // from an owner that is not a superuser, Neon's included.
  it('rotates the password as the owner: the old one stops working, the new one works', async () => {
    await withRole(async (_asRole, role, oldPassword) => {
      const newPassword = randomBytes(32).toString('base64url')
      await getPool().query(upsertRoleStatement(role, newPassword, true))

      const withOld = createPool(connectionStringFor(process.env.DATABASE_URL!, role, oldPassword), false)
      const withNew = createPool(connectionStringFor(process.env.DATABASE_URL!, role, newPassword), false)
      try {
        await expect(withOld.query('SELECT 1')).rejects.toMatchObject({ code: '28P01' })
        expect((await withNew.query('SELECT 1 AS ok')).rows[0]).toEqual({ ok: 1 })
      } finally {
        await withOld.end()
        await withNew.end()
      }
    })
  })
})
