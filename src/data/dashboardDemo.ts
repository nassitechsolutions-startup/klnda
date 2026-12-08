// An illustration of the espace pro, labelled as an example wherever it is shown (its figures are
// not results anyone measured).
// Shared "pro dashboard" demo content — used by both the landing page's ForBusinesses teaser
// and the full /entreprises marketing page (same seed values in the reference mockups,
// klnda-spec.md §20).

export interface DashboardKpi {
  label: string
  target: number
  prefix?: string
  suffix?: string
}

export interface DashboardAgendaRow {
  time: string
  name: string
  service: string
}

type Locale = 'fr' | 'en'

export const dashboardKpis: Record<Locale, DashboardKpi[]> = {
  fr: [
    { label: 'Cette semaine', target: 128 },
    { label: 'No-shows', target: 31, prefix: '−', suffix: '%' },
    { label: 'Remplissage', target: 82, suffix: '%' },
  ],
  en: [
    { label: 'This week', target: 128 },
    { label: 'No-shows', target: 31, prefix: '−', suffix: '%' },
    { label: 'Fill rate', target: 82, suffix: '%' },
  ],
}

// Client names/services aren't translated in the mockup either — kept in French in both locales.
export const dashboardAgenda: DashboardAgendaRow[] = [
  { time: '09:00', name: 'Aïcha N.', service: 'Tresses · 120 min' },
  { time: '11:30', name: 'Serge M.', service: 'Coupe · 30 min' },
  { time: '14:00', name: 'Laure T.', service: 'Manucure · 45 min' },
  { time: '16:15', name: 'Ngo B.', service: 'Soin visage · 60 min' },
]
