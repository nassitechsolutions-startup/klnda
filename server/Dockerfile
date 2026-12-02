# klnda API image. The same image runs the HTTP server and the four one-off processes; only the
# command differs (Twelve-Factor, factor 12: admin processes run in the same codebase and
# environment as the app):
#
#   node --enable-source-maps src/server.js        the API (default)
#   node --enable-source-maps scripts/migrate.js   apply pending migrations, before a deploy
#   node --enable-source-maps scripts/bootstrap.js prepare a fresh production database, ONCE, from the
#                                                  operator's machine (see the script; it refuses to run on a platform)
#   node --enable-source-maps scripts/jobs.js      scheduled work, every 15 minutes
#   node --enable-source-maps scripts/worker.js    drain the notification queue
#   node --enable-source-maps scripts/reconcile.js reconcile pending Mobile Money payments
#   node --enable-source-maps scripts/calendar.js  Google Calendar sync both ways, every 15 minutes
#                                                  (exits 0 doing nothing when the sync is not configured)
#
# None of the one-off processes needs COOKIE_SECRET: give it to the API service only.
#
# Configuration comes only from the environment, never from a file in the image: server/.env is
# excluded by .dockerignore, and must stay that way.

# Node 26 is the active LTS, and the version CI tests on.
FROM node:26.13.0-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY scripts ./scripts
RUN npm run build

FROM node:26.13.0-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
# Production dependencies only: no compiler, no test runner, no dotenv in the running image.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
# The build output keeps the source layout (src/, scripts/), so scripts/migrate.js finds
# ../migrations exactly as it does when run from source.
COPY --from=build /app/dist/ ./
COPY migrations ./migrations
# The image's unprivileged user: a compromised process cannot rewrite the code it runs.
USER node
# Cloud Run sets PORT (8080); the server reads it, and defaults to 8787 elsewhere.
EXPOSE 8080
# node is PID 1, so it receives SIGTERM directly and lib/shutdown.ts drains before exiting.
CMD ["node", "--enable-source-maps", "src/server.js"]
