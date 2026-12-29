import { useState } from 'react'

export function useNetworkMenu() {
  const [open, setOpen] = useState(false)
  return { open, toggle: () => setOpen(previous => !previous) }
}
