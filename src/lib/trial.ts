/**
 * Rendering of the free-trial length (klnda-spec.md §10.2/§10.4).
 *
 * The setting is a length *and* a unit, because an admin can set the trial to days, weeks or
 * months. The UI used to hardcode "14 jours", so converting everything to days would have been
 * the smaller change — but "1 mois" is not 30 days, and a trial of two weeks shown as "14 jours"
 * is a different promise from the one the admin wrote. The unit is therefore kept and translated,
 * with i18next handling the plural for each language's own rules.
 */
import type { TFunction } from 'i18next'
import type { TrialUnit } from './settingsApi'

const UNIT_KEYS: Record<TrialUnit, string> = {
  days: 'trial.day',
  weeks: 'trial.week',
  months: 'trial.month',
}

/** e.g. "14 jours", "2 semaines", "1 mois" — or "14 days", "2 weeks", "1 month". */
export function formatTrialDuration(t: TFunction, length: number, unit: TrialUnit): string {
  return t(UNIT_KEYS[unit], { count: length })
}
