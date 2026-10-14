import { describe, expect, it } from 'vitest'
import {
  COMPLETION_GRACE_MINUTES,
  completionCutoff,
  CUT_AFTER_UNPAID_DAYS,
  cutIsDue,
  REMINDER_OFFSETS,
  reminderInstant,
  reminderIsStillUseful,
  reminderLogicalKey,
  TRIAL_WARNING_DAYS_BEFORE,
  trialWarningDueDays,
  trialWarningLogicalKey,
  wholeDaysBetween,
} from '../../../src/lib/jobs/schedule.js'

const NOW = new Date('2026-07-14T10:00:00.000Z')

describe('REMINDER_OFFSETS', () => {
  // §15: "Intervalles de rappel : J-1 et H-2, fixes." §18.5 adds that no setting is exposed and
  // no interval column is added, so these two numbers are the whole specification.
  it('is exactly the two fixed offsets of the spec', () => {
    expect(REMINDER_OFFSETS.map((offset) => offset.hoursBefore)).toEqual([24, 2])
    expect(REMINDER_OFFSETS.map((offset) => offset.templateKey)).toEqual(['appt_reminder_24h', 'appt_reminder_h2'])
  })
})

describe('reminderInstant', () => {
  it('counts back from the appointment, not from now', () => {
    const startsAt = new Date('2026-07-16T08:00:00.000Z')

    expect(reminderInstant(startsAt, 24).toISOString()).toBe('2026-07-15T08:00:00.000Z')
    expect(reminderInstant(startsAt, 2).toISOString()).toBe('2026-07-16T06:00:00.000Z')
  })

  // Deriving the instant from the appointment is what makes §15's "reprogrammation si starts_at
  // change" automatic rather than something a caller has to remember.
  it('moves with the appointment when it is rescheduled', () => {
    const before = reminderInstant(new Date('2026-07-16T08:00:00.000Z'), 2)
    const after = reminderInstant(new Date('2026-07-17T08:00:00.000Z'), 2)

    expect(after.getTime() - before.getTime()).toBe(86_400_000)
  })
})

describe('reminderIsStillUseful', () => {
  it('keeps a reminder whose moment is ahead', () => {
    expect(reminderIsStillUseful(new Date('2026-07-16T08:00:00.000Z'), 24, NOW)).toBe(true)
  })

  // An appointment booked for tomorrow afternoon has already missed its own J-1 reminder, and
  // queuing it anyway would fire immediately — telling the client their appointment is tomorrow
  // moments after they booked it.
  it('drops a reminder whose moment has passed', () => {
    // Booked at 10:00 for 08:00 tomorrow: the J-1 reminder was due at 08:00 today, two hours ago.
    const tomorrowMorning = new Date('2026-07-15T08:00:00.000Z')

    expect(reminderIsStillUseful(tomorrowMorning, 24, NOW)).toBe(false)
    // H-2 is still ahead, so that one is kept — the two offsets are decided independently.
    expect(reminderIsStillUseful(tomorrowMorning, 2, NOW)).toBe(true)
  })

  it('keeps both for an appointment far enough ahead', () => {
    const dayAfterTomorrow = new Date('2026-07-16T08:00:00.000Z')

    expect(reminderIsStillUseful(dayAfterTomorrow, 24, NOW)).toBe(true)
    expect(reminderIsStillUseful(dayAfterTomorrow, 2, NOW)).toBe(true)
  })

  it('drops both for an appointment within the hour', () => {
    const soon = new Date('2026-07-14T10:30:00.000Z')

    expect(reminderIsStillUseful(soon, 24, NOW)).toBe(false)
    expect(reminderIsStillUseful(soon, 2, NOW)).toBe(false)
  })

  // The boundary is strict: a reminder due exactly now has nothing left to warn about.
  it('drops a reminder due exactly now', () => {
    const startsAt = new Date(NOW.getTime() + 2 * 3_600_000)

    expect(reminderIsStillUseful(startsAt, 2, NOW)).toBe(false)
  })
})

describe('reminderLogicalKey', () => {
  // §5.8 gives this exact shape as its example.
  it('matches the key the spec writes out', () => {
    expect(reminderLogicalKey('abc', 'appt_reminder_h2')).toBe('appt:abc:reminder_h2')
    expect(reminderLogicalKey('abc', 'appt_reminder_24h')).toBe('appt:abc:reminder_24h')
  })

  it('gives the two offsets distinct keys', () => {
    expect(reminderLogicalKey('abc', 'appt_reminder_24h')).not.toBe(reminderLogicalKey('abc', 'appt_reminder_h2'))
  })
})

describe('completionCutoff', () => {
  // §7.8's grace period. An appointment ending at 17:00 must not flip to TERMINE at 17:00:01,
  // while the business may still be finishing up and could still mark a no-show.
  it('is the grace period before now', () => {
    expect(COMPLETION_GRACE_MINUTES).toBe(15)
    expect(completionCutoff(NOW).toISOString()).toBe('2026-07-14T09:45:00.000Z')
  })
})

describe('trialWarningDueDays', () => {
  it('is the two offsets of §10.2 and nothing else', () => {
    expect(TRIAL_WARNING_DAYS_BEFORE).toEqual([3, 1])
  })

  it.each([3, 1])('reports a warning due %i days before the end', (days) => {
    const trialEndsAt = new Date(NOW.getTime() + days * 86_400_000 + 3_600_000)

    expect(trialWarningDueDays(trialEndsAt, NOW)).toBe(days)
  })

  it.each([5, 4, 2, 0])('reports nothing %i days before the end', (days) => {
    const trialEndsAt = new Date(NOW.getTime() + days * 86_400_000 + 3_600_000)

    expect(trialWarningDueDays(trialEndsAt, NOW)).toBeNull()
  })

  // Compared on whole days, so an hourly job sends one warning on the day it falls due rather
  // than one every hour. The queue's uniqueness constraint would catch repeats, but relying on
  // it to paper over a wrong schedule hides the mistake.
  it('gives the same answer throughout the day it falls due', () => {
    const trialEndsAt = new Date('2026-07-17T23:00:00.000Z')
    const morning = new Date('2026-07-14T06:00:00.000Z')
    const evening = new Date('2026-07-14T21:00:00.000Z')

    expect(trialWarningDueDays(trialEndsAt, morning)).toBe(trialWarningDueDays(trialEndsAt, evening))
  })
})

describe('trialWarningLogicalKey', () => {
  // One key per offset, so both warnings can be sent rather than the second colliding with the
  // first and being dropped as a duplicate.
  it('distinguishes the two offsets', () => {
    expect(trialWarningLogicalKey('s1', 3)).toBe('sub:s1:trial_ending_j3')
    expect(trialWarningLogicalKey('s1', 1)).not.toBe(trialWarningLogicalKey('s1', 3))
  })
})

describe('cutIsDue', () => {
  it('is the seven-day delay of §10.5', () => {
    expect(CUT_AFTER_UNPAID_DAYS).toBe(7)
  })

  it('refuses before the delay and allows on or after it', () => {
    const sixDaysAgo = new Date(NOW.getTime() - 6 * 86_400_000)
    const sevenDaysAgo = new Date(NOW.getTime() - 7 * 86_400_000)
    const tenDaysAgo = new Date(NOW.getTime() - 10 * 86_400_000)

    expect(cutIsDue(sixDaysAgo, NOW)).toBe(false)
    expect(cutIsDue(sevenDaysAgo, NOW)).toBe(true)
    expect(cutIsDue(tenDaysAgo, NOW)).toBe(true)
  })

  // Counted in whole days, so the cut lands on the same calendar day whatever time the job runs.
  it('does not depend on the hour the job runs', () => {
    const sevenDaysAgo = new Date(NOW.getTime() - 7 * 86_400_000)
    const laterSameDay = new Date(NOW.getTime() + 8 * 3_600_000)

    expect(cutIsDue(sevenDaysAgo, laterSameDay)).toBe(true)
  })
})

describe('wholeDaysBetween', () => {
  it('floors a partial day', () => {
    expect(wholeDaysBetween(NOW, new Date(NOW.getTime() + 86_400_000 - 1))).toBe(0)
    expect(wholeDaysBetween(NOW, new Date(NOW.getTime() + 86_400_000))).toBe(1)
  })

  it('is negative when the target is in the past', () => {
    expect(wholeDaysBetween(NOW, new Date(NOW.getTime() - 86_400_000))).toBe(-1)
  })
})
