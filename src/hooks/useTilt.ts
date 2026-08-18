import { useState, type MouseEvent } from 'react'

// Cursor-driven 3D tilt for the hero visual, matching the mockup's onTilt/offTilt exactly.
export function useTilt() {
  const [tilt, setTilt] = useState({ x: 0, y: 0 })

  function onMouseMove(event: MouseEvent<HTMLElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - rect.left) / rect.width - 0.5
    const y = (event.clientY - rect.top) / rect.height - 0.5
    setTilt({ x: +(x * 11).toFixed(2), y: +(-y * 8).toFixed(2) })
  }

  function onMouseLeave() {
    setTilt({ x: 0, y: 0 })
  }

  return {
    transform: `rotateY(${tilt.x}deg) rotateX(${tilt.y}deg)`,
    onMouseMove,
    onMouseLeave,
  }
}
