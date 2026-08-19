import { Route, Routes } from 'react-router-dom'
import { BookingPage } from './features/booking/BookingPage'
import { BusinessesPage } from './features/businesses/BusinessesPage'
import { LandingPage } from './features/landing/LandingPage'
import { SearchPage } from './features/search/SearchPage'
import { StaticPage } from './features/staticPages/StaticPage'

function App() {
  return (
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
      <Route path="/:slug" element={<BookingPage />} />
    </Routes>
  )
}

export default App
