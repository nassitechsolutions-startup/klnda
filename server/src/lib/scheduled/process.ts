import { getPool } from '../../db.js'
import { defaultTaskRunners, stdoutLogger, type TaskName } from './tasks.js'

/**
 * Runs one task as a one-off process (Twelve-Factor, factor 12) and exits: 0 when it ran, 1 when
 * it failed or could not run with this configuration, so the platform scheduler notices. A task
 * that fails silently is worse than one that does not run: reminders stop and nothing says so.
 */
export async function runTaskAsProcess(name: TaskName): Promise<void> {
  const pool = getPool()
  try {
    const report = await defaultTaskRunners(pool, stdoutLogger)[name]()
    console.log(JSON.stringify({ task: name, ...report }))
  } catch (err) {
    // The message only: never a token, a payload or a response body.
    console.error(JSON.stringify({ task: name, error: err instanceof Error ? err.message : String(err) }))
    process.exitCode = 1
  } finally {
    await pool.end()
  }
}
