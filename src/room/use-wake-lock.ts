import { useEffect } from 'react'

/** Keeps the screen on while the table is open. Phones that cannot do this just dim as usual. */
export function useWakeLock() {
  useEffect(() => {
    if (!('wakeLock' in navigator)) return
    let disposed = false
    let lock: WakeLockSentinel | undefined
    const request = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const next = await navigator.wakeLock.request()
        if (disposed) await next.release()
        else lock = next
      } catch {
        // Refused, for example on low battery.
      }
    }
    void request()
    document.addEventListener('visibilitychange', request)
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', request)
      void lock?.release()
    }
  }, [])
}
