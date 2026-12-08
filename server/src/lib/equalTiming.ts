/**
 * Answers no earlier than `floorMs` after `startedAt`, whatever `work` does, and no later either
 * as long as the work before it fitted in the floor.
 *
 * For a route whose duration must not depend on what it found (ASVS V6, equal timing): the
 * password-reset request sends its e-mail only when the address has an account, so without a floor
 * a known address would answer slower than an unknown one. `work` runs inside the floor; if it is
 * not finished when the floor is reached, the answer goes anyway and the work carries on (a
 * message not sent by then stays queued and the scheduler sends it). A rejection of `work` is
 * swallowed: it would otherwise surface unhandled once the floor has answered.
 */
export async function answerAfterFloor(startedAt: number, floorMs: number, work: Promise<unknown>, now: () => number = Date.now): Promise<void> {
  const remaining = Math.max(0, startedAt + floorMs - now())
  let timer: ReturnType<typeof setTimeout> | undefined
  const floor = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, remaining)
  })
  try {
    await Promise.race([work.then(() => floor, () => floor), floor])
  } finally {
    clearTimeout(timer)
  }
}
