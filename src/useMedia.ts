import { useEffect, useState } from 'react'
export function useMedia(rule: string) {
  const [matched, set] = useState(() => matchMedia(rule).matches)
  useEffect(() => {
    const q = matchMedia(rule)
    const sync = () => set(q.matches)
    q.addEventListener('change', sync)
    sync()
    return () => q.removeEventListener('change', sync)
  }, [rule])
  return matched
}
