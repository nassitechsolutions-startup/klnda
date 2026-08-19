import { Route, Routes } from 'react-router-dom'
import { BookingPage } from './features/booking/BookingPage'
import { LandingPage } from './features/landing/LandingPage'

function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/:slug" element={<BookingPage />} />
    </Routes>
  )
}

export default App
