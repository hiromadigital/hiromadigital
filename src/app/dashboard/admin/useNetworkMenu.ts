import { useEffect, useState } from 'react'

export function useNetworkMenu(userId?: string) {
  const key = userId ? 'hiroma.admin.network.open.' + userId : null
  const [choice, setChoice] = useState<{key:string; open:boolean} | null>(null)

  useEffect(() => {
    if (!key) return
    try {
      setChoice({ key, open: localStorage.getItem(key) !== 'false' })
    } catch {
      // Storage may be unavailable in private browsing.
    }
  }, [key])

  const open = choice && choice.key === key ? choice.open : true
  function toggle() {
    if (!key) return
    setChoice({ key, open: !open })
    try {
      localStorage.setItem(key, String(!open))
    } catch {
      // The in-memory choice still applies while the layout is mounted.
    }
  }
  return { open, toggle }
}
