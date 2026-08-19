import { Route, Routes } from 'react-router-dom'
import { BookingPage } from './features/booking/BookingPage'
import { BusinessesPage } from './features/businesses/BusinessesPage'
import { LandingPage } from './features/landing/LandingPage'
import { SearchPage } from './features/search/SearchPage'

function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/recherche" element={<SearchPage />} />
      <Route path="/entreprises" element={<BusinessesPage />} />
      <Route path="/:slug" element={<BookingPage />} />
    </Routes>
  )
}

export default App
