/**
 * The database role the API runs as in production (ASVS V13, least privilege).
 *
 * The owner role that creates the schema can also drop it. The API never needs that: it reads and
 * writes rows and draws numbers from two sequences. So production gives it a role of its own that
 * can do exactly that, and keeps the owner for the migrations, which run as a separate one-off
 * process. A flaw in the API (an injection the parameterised queries somehow missed, a stolen
 * connection string) then reaches the rows, never the tables themselves.
 *
 * What the role is refused, by construction: CREATE, ALTER, DROP and TRUNCATE on anything, and
 * any write to the migration ledger.
 */

/** Postgres folds unquoted names to lower case; a role name outside this shape is refused. */
const ROLE_NAME = /^[a-z_][a-z0-9_]{0,62}$/

export function assertRoleName(role: string): string {
  if (!ROLE_NAME.test(role)) throw new Error(`Invalid role name "${role}": lower-case letters, digits and _ only.`)
  return role
}

/**
 * The grants, in order. Idempotent: scripts/migrate.ts re-applies them after every run, which is
 * what covers a table a later migration adds, instead of default privileges that only follow the
 * role that set them.
 */
export function appRoleGrantStatements(role: string): string[] {
  const r = `"${assertRoleName(role)}"`
  return [
    // Nothing granted through PUBLIC either: Postgres 15+ no longer gives PUBLIC CREATE on the
    // public schema, and this makes it explicit on a database that predates that default.
    'REVOKE CREATE ON SCHEMA public FROM PUBLIC',
    `REVOKE ALL ON SCHEMA public FROM ${r}`,
    `GRANT USAGE ON SCHEMA public TO ${r}`,
    `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${r}`,
    `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${r}`,
    // The ledger of applied migrations is the migration process's business alone.
    `REVOKE ALL ON schema_migrations FROM ${r}`,
    `REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${r}`,
    // USAGE is what nextval() needs (the public references, and every serial column's default).
    `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${r}`,
  ]
}

/**
 * CREATE ROLE or, for a role that exists, ALTER ROLE: the same call creates the role and rotates its
 * password.
 *
 * The password goes in the statement itself, over the TLS connection. A SCRAM verifier computed on
 * this machine would keep it off the wire, but Neon refuses one ("Neon only supports being given
 * plaintext passwords"): its control plane manages role passwords. Utility statements take no bind
 * parameters, so the password is restricted to a shape that cannot close the literal: generated
 * base64url, at least 32 characters.
 */
export function upsertRoleStatement(role: string, password: string, exists: boolean): string {
  if (!/^[A-Za-z0-9_-]{32,}$/.test(password)) throw new Error('The password must be generated base64url, at least 32 characters.')
  const r = `"${assertRoleName(role)}"`
  // The attributes are spelled out rather than left to defaults: none of them is ever wanted here.
  const attributes = 'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS'
  return `${exists ? 'ALTER' : 'CREATE'} ROLE ${r} WITH ${attributes} PASSWORD '${password}'`
}

/** The owner's connection string with the role's credentials in place of the owner's. */
export function connectionStringFor(ownerUrl: string, role: string, password: string): string {
  const url = new URL(ownerUrl)
  url.username = assertRoleName(role)
  url.password = password
  return url.toString()
}
