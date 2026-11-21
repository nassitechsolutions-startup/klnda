import type { TourStep } from './GuidedTour'

/**
 * The guided tours, one per space. Each step names the `data-tour` attribute of the element it
 * explains; a step whose element is not on screen (the side menu on a phone) is left out.
 * The text lives in the locale files under `guides.<space>.<step>`.
 */
function step(space: string, id: string, target?: string, side?: TourStep['side']): TourStep {
  return { id, target, side, titleKey: `guides.${space}.${id}.title`, bodyKey: `guides.${space}.${id}.body` }
}

export const PRO_TOUR: TourStep[] = [
  step('pro', 'welcome'),
  step('pro', 'checklist', 'pro-checklist'),
  step('pro', 'kpis', 'pro-kpis'),
  step('pro', 'agenda', 'pro-agenda', 'top'),
  step('pro', 'nav', 'pro-nav', 'right'),
  step('pro', 'help', 'pro-help', 'right'),
  step('pro', 'restart', 'pro-tour-restart', 'bottom'),
]

export const ADMIN_TOUR: TourStep[] = [
  step('admin', 'welcome'),
  step('admin', 'kpis', 'admin-kpis'),
  step('admin', 'period', 'admin-period', 'bottom'),
  step('admin', 'nav', 'admin-nav', 'right'),
  step('admin', 'restart', 'admin-tour-restart', 'bottom'),
]

export const CLIENT_TOUR: TourStep[] = [
  step('client', 'welcome'),
  step('client', 'newBooking', 'client-new-booking', 'bottom'),
  step('client', 'tabs', 'client-tabs', 'bottom'),
  step('client', 'list', 'client-list', 'top'),
  step('client', 'restart', 'client-tour-restart', 'bottom'),
]
