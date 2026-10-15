import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    // Integration tests hit the real Neon database over the network, and each db.query() call
    // is itself 3 round trips once wrapped in a savepoint (test/helpers/testDb.ts) — a test
    // chaining several requests easily has dozens of round trips. Default 5s is far too tight.
    //
    // 30s was still too tight from a developer machine far from the Neon region: a single
    // request measured ~3s round trip, and Neon's scale-to-zero adds ~20s to the first
    // connection after an idle period, so whole files were failing on timeouts rather than on
    // anything the tests asserted. CI runs much closer to the database and will not need the
    // headroom, but a timeout that only passes in CI is not a usable local suite.
    testTimeout: 120000,
  },
})
