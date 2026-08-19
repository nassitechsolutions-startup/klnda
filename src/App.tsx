import { Route, Routes } from 'react-router-dom'
import { BookingPage } from './features/booking/BookingPage'
import { LandingPage } from './features/landing/LandingPage'
import { SearchPage } from './features/search/SearchPage'

function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/recherche" element={<SearchPage />} />
      <Route path="/:slug" element={<BookingPage />} />
    </Routes>
  )
}

export default App
