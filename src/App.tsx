import { Navigate, Route, Routes } from 'react-router-dom'
import { AdminBusinessesPage } from './features/admin/AdminBusinessesPage'
import { AdminOverviewPage } from './features/admin/AdminOverviewPage'
import { AdminSettingsPage } from './features/admin/AdminSettingsPage'
import { AdminModerationPage } from './features/admin/AdminModerationPage'
import { AdminSubscriptionsPage } from './features/admin/AdminSubscriptionsPage'
import { AdminChangePasswordPage } from './features/auth/AdminChangePasswordPage'
import { AuthPage } from './features/auth/AuthPage'
import { ForgotPasswordPage } from './features/auth/ForgotPasswordPage'
import { BookingPage } from './features/booking/BookingPage'
import { BusinessesPage } from './features/businesses/BusinessesPage'
import { ClientAppointmentsPage } from './features/client/ClientAppointmentsPage'
import { LandingPage } from './features/landing/LandingPage'
import { OnboardingPage } from './features/onboarding/OnboardingPage'
import { ProOverviewPage } from './features/pro/ProOverviewPage'
import { ProProfilePage } from './features/pro/ProProfilePage'
import { ProRequestsPage } from './features/pro/ProRequestsPage'
import { ProSchedulePage } from './features/pro/ProSchedulePage'
import { ProServicesPage } from './features/pro/ProServicesPage'
import { ProSubscriptionPage } from './features/pro/ProSubscriptionPage'
import { SearchPage } from './features/search/SearchPage'
import { StaticPage } from './features/staticPages/StaticPage'
import { MaintenanceGate } from './features/system/MaintenanceGate'
import { NotFoundPage } from './features/system/NotFoundPage'

function App() {
  return (
    <MaintenanceGate>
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
    </MaintenanceGate>
  )
}

export default App
