// klnda scheduler: a Cloudflare Worker that starts the API's scheduled tasks, for a host with no
// scheduler of its own (see ../../src/routes/scheduledTasks.ts and README.md next to this file).
//
// It only calls POST /internal/tasks/:name; the work, its locking and its logging are the API's.
// Configuration (wrangler.toml, and secrets set with `wrangler secret put`, never in a file):
//   API_URL              https://api.klnda.cm
//   SCHEDULER_SECRET     the API's SCHEDULER_SECRET
//   ORIGIN_AUTH_SECRET   the API's ORIGIN_AUTH_SECRET, so the call passes the origin lock whether or
//                        not Cloudflare's header rule applies to a Worker's own requests
import { tasksDueAt } from '../../src/lib/scheduled/cadence.ts'

async function start(env, task) {
  const response = await fetch(`${env.API_URL}/internal/tasks/${task}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${env.SCHEDULER_SECRET}`,
      'x-klnda-origin-auth': env.ORIGIN_AUTH_SECRET,
    },
  })
  // 202 started, 409 still running from the previous call: both fine. Anything else is logged and
  // visible in the Worker's logs; the status only, never a header or a body.
  const ok = response.status === 202 || response.status === 409
  console[ok ? 'log' : 'error'](JSON.stringify({ task, status: response.status }))
}

export default {
  async scheduled(controller, env, ctx) {
    if (!env.API_URL || !env.SCHEDULER_SECRET || !env.ORIGIN_AUTH_SECRET) {
      console.error(JSON.stringify({ error: 'API_URL, SCHEDULER_SECRET and ORIGIN_AUTH_SECRET are all required' }))
      return
    }
    const tasks = tasksDueAt(new Date(controller.scheduledTime))
    ctx.waitUntil(Promise.allSettled(tasks.map((task) => start(env, task))))
  },

  // No HTTP surface: the Worker is only ever started by its cron.
  async fetch() {
    return new Response('Not found', { status: 404 })
  },
}
