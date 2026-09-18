import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    // Integration tests hit the real Neon database over the network, and each db.query() call
    // is itself 3 round trips once wrapped in a savepoint (test/helpers/testDb.ts) — a test
    // chaining several requests easily has dozens of round trips. Default 5s is far too tight.
    testTimeout: 30000,
  },
})
