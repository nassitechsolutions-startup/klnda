# Scheduler Worker

A Cloudflare Worker that starts the API's scheduled tasks, for a host that cannot run the one-off
processes on a schedule itself, such as Render's free plan. On Cloud Run, Cloud Scheduler runs
`scripts/*.js` from the image instead: leave `SCHEDULER_SECRET` unset there, so the API exposes no
task route, and do not deploy this Worker.

## How it works

- The Worker fires every thirty minutes, at :05 and :35 (`wrangler.toml`): often enough for reminders, rare enough to let the free Neon database sleep.
- At each tick it calls `POST https://api.klnda.cm/internal/tasks/<name>` for each task due
  (`src/lib/scheduled/cadence.ts`):
  - the notification queue on every run;
  - the jobs, the payment reconciliation and the calendar sync on every run too.
- The API checks the bearer secret and the origin lock, answers 202, and runs the task itself
  (`src/routes/scheduledTasks.ts`). The outcome of each task is in the API's logs.
- The Worker's own logs show one line per call with its HTTP status: 202 means started, and 409
  means the previous run of that task had not finished yet. Anything else needs a look.
- A timed message (a reminder, a trial or arrears warning) leaves up to thirty minutes after its
  moment. A message triggered by an action, the reset link included, is sent before the request
  answers; only one whose immediate sending failed waits for the next run.
- The Better Stack heartbeat of the jobs (`HEARTBEAT_JOBS_URL`) must expect this cadence: period
  1800 s, grace 900 s. Change the heartbeat first when the cron changes, or every run reads as late.

## Deploying it (Cloudflare account of the domain)

```bash
cd server/deploy/scheduler
npx wrangler login
# The two secrets, each pasted once at the prompt (never on the command line):
npx wrangler secret put SCHEDULER_SECRET     # the API's SCHEDULER_SECRET
npx wrangler secret put ORIGIN_AUTH_SECRET   # the API's ORIGIN_AUTH_SECRET
npx wrangler deploy
```

It runs on Cloudflare's free Workers plan: one cron trigger out of the five allowed per account,
and a few hundred requests a day.

## Rotating the secret

1. Generate a new one.
2. Set it on the API and redeploy.
3. Set it on the Worker with `wrangler secret put SCHEDULER_SECRET`.

Between steps 2 and 3, the Worker's calls answer 401 and the tasks wait: they are all catch-up
work, so a few minutes' gap only delays them.
