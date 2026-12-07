import { describe, expect, it } from 'vitest'
import { tasksDueAt } from '../../src/lib/scheduled/cadence.js'
import { TASK_NAMES } from '../../src/lib/scheduled/tasks.js'

describe('tasksDueAt', () => {
  // Every quarter hour: the database sleeps between runs (cadence.ts).
  it('drains the notification queue on every run', () => {
    for (let minute = 5; minute < 60; minute += 15) {
      expect(tasksDueAt(new Date(Date.UTC(2026, 11, 2, 10, minute)))).toContain('notifications')
    }
  })

  it('runs every task at five past each quarter, and only the queue at any other minute', () => {
    for (const minute of [5, 20, 35, 50]) expect(tasksDueAt(new Date(Date.UTC(2026, 11, 2, 10, minute))).sort()).toEqual([...TASK_NAMES].sort())
    for (const minute of [0, 15, 21]) expect(tasksDueAt(new Date(Date.UTC(2026, 11, 2, 10, minute)))).toEqual(['notifications'])
  })

  // A counter is not a deadline: every task must come round at least once an hour.
  it('starts every task at least once an hour', () => {
    const seen = new Set<string>()
    for (let minute = 5; minute < 60; minute += 15) for (const task of tasksDueAt(new Date(Date.UTC(2026, 11, 2, 10, minute)))) seen.add(task)
    expect([...seen].sort()).toEqual([...TASK_NAMES].sort())
  })
})

// A rule expressed twice drifts: the cadence assumes the Worker's cron, so the test reads both.
describe('the scheduler Worker', () => {
  it('fires on the cron the cadence was written for', async () => {
    const { readFileSync } = await import('node:fs')
    const { CRON_EXPRESSION } = await import('../../src/lib/scheduled/cadence.js')
    const toml = readFileSync(new URL('../../deploy/scheduler/wrangler.toml', import.meta.url), 'utf8')
    const crons = toml.split(/\r?\n/).filter((line) => line.startsWith('crons = '))
    expect(crons).toEqual([`crons = ["${CRON_EXPRESSION}"]`])
  })
})
