import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { PageLoading } from './components/PageLoading'
import { LandingPage } from './features/landing/LandingPage'
import { MaintenanceGate } from './features/system/MaintenanceGate'
import { useReloadOnNewVersion } from './hooks/useReloadOnNewVersion'

// Every page but the landing page is its own chunk, loaded when first visited. Before this the
// whole application (back-office and espace pro included) was one 1.4 MB script that a client
// opening a booking link downloaded and parsed before seeing anything: seconds on a mobile
// connection. The landing page stays in the main bundle so the front door renders at once.
const AdminBusinessesPage = lazy(() => import('./features/admin/AdminBusinessesPage').then((m) => ({ default: m.AdminBusinessesPage })))
const AdminOverviewPage = lazy(() => import('./features/admin/AdminOverviewPage').then((m) => ({ default: m.AdminOverviewPage })))
const AdminSettingsPage = lazy(() => import('./features/admin/AdminSettingsPage').then((m) => ({ default: m.AdminSettingsPage })))
const AdminModerationPage = lazy(() => import('./features/admin/AdminModerationPage').then((m) => ({ default: m.AdminModerationPage })))
const AdminSubscriptionsPage = lazy(() => import('./features/admin/AdminSubscriptionsPage').then((m) => ({ default: m.AdminSubscriptionsPage })))
const AdminChangePasswordPage = lazy(() => import('./features/auth/AdminChangePasswordPage').then((m) => ({ default: m.AdminChangePasswordPage })))
const AuthPage = lazy(() => import('./features/auth/AuthPage').then((m) => ({ default: m.AuthPage })))
const ForgotPasswordPage = lazy(() => import('./features/auth/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })))
const BookingPage = lazy(() => import('./features/booking/BookingPage').then((m) => ({ default: m.BookingPage })))
const BusinessesPage = lazy(() => import('./features/businesses/BusinessesPage').then((m) => ({ default: m.BusinessesPage })))
const ClientAppointmentsPage = lazy(() => import('./features/client/ClientAppointmentsPage').then((m) => ({ default: m.ClientAppointmentsPage })))
const OnboardingPage = lazy(() => import('./features/onboarding/OnboardingPage').then((m) => ({ default: m.OnboardingPage })))
const ProOverviewPage = lazy(() => import('./features/pro/ProOverviewPage').then((m) => ({ default: m.ProOverviewPage })))
const ProProfilePage = lazy(() => import('./features/pro/ProProfilePage').then((m) => ({ default: m.ProProfilePage })))
const ProRequestsPage = lazy(() => import('./features/pro/ProRequestsPage').then((m) => ({ default: m.ProRequestsPage })))
const ProSchedulePage = lazy(() => import('./features/pro/ProSchedulePage').then((m) => ({ default: m.ProSchedulePage })))
const ProServicesPage = lazy(() => import('./features/pro/ProServicesPage').then((m) => ({ default: m.ProServicesPage })))
const ProSubscriptionPage = lazy(() => import('./features/pro/ProSubscriptionPage').then((m) => ({ default: m.ProSubscriptionPage })))
const SearchPage = lazy(() => import('./features/search/SearchPage').then((m) => ({ default: m.SearchPage })))
const StaticPage = lazy(() => import('./features/staticPages/StaticPage').then((m) => ({ default: m.StaticPage })))
const NotFoundPage = lazy(() => import('./features/system/NotFoundPage').then((m) => ({ default: m.NotFoundPage })))


function App() {
  // After a deployment, a page left open moves on to the new code at its next change of page.
  useReloadOnNewVersion()
  return (
    <MaintenanceGate>
      {/* A page's code on its way says nothing about the session: no "unreachable" notice here. */}
      <Suspense fallback={<PageLoading sessionAware={false} />}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/recherche" element={<SearchPage />} />
          <Route path="/entreprises" element={<BusinessesPage />} />
          <Route path="/contact" element={<StaticPage page="contact" />} />
          <Route path="/faq" element={<StaticPage page="faq" />} />
          <Route path="/aide-entreprises" element={<StaticPage page="help" />} />
          <Route path="/cgu" element={<StaticPage page="cgu" />} />
          <Route path="/confidentialite" element={<StaticPage page="privacy" />} />
          <Route path="/cookies" element={<StaticPage page="cookies" />} />
          {/* key forces a remount when navigating between the two — they render the same component
              type, and React Router only re-renders in place (initialScreen wouldn't re-apply). */}
          <Route path="/connexion" element={<AuthPage key="login" initialScreen="login" />} />
          <Route path="/inscription" element={<AuthPage key="signup" initialScreen="signup" />} />
          <Route path="/mot-de-passe-oublie" element={<ForgotPasswordPage />} />
          <Route path="/admin/changement-mot-de-passe" element={<AdminChangePasswordPage />} />
          <Route path="/onboarding-entreprise" element={<OnboardingPage />} />
          <Route path="/mes-rendez-vous" element={<ClientAppointmentsPage />} />
          <Route path="/admin" element={<Navigate to="/admin/vue-ensemble" replace />} />
          <Route path="/admin/vue-ensemble" element={<AdminOverviewPage />} />
          <Route path="/admin/entreprises" element={<AdminBusinessesPage />} />
          <Route path="/admin/entreprises/:id" element={<AdminBusinessesPage />} />
          <Route path="/admin/abonnements" element={<AdminSubscriptionsPage />} />
          <Route path="/admin/abonnements/:id" element={<AdminSubscriptionsPage />} />
          <Route path="/admin/moderation" element={<AdminModerationPage />} />
          <Route path="/admin/parametres" element={<AdminSettingsPage />} />
          <Route path="/pro" element={<Navigate to="/pro/vue-ensemble" replace />} />
          <Route path="/pro/vue-ensemble" element={<ProOverviewPage />} />
          <Route path="/pro/demandes" element={<ProRequestsPage />} />
          <Route path="/pro/services" element={<ProServicesPage />} />
          <Route path="/pro/horaires" element={<ProSchedulePage />} />
          <Route path="/pro/profil" element={<ProProfilePage />} />
          <Route path="/pro/abonnement" element={<ProSubscriptionPage />} />
          <Route path="/:slug" element={<BookingPage />} />
          {/* Anything with more than one path segment and no match above. Single-segment paths are
              claimed by /:slug, where an unknown slug gets the booking page's own not-found state
              (spec §13.4 keeps the two notices separate on purpose). */}
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </MaintenanceGate>
  )
}

export default App
