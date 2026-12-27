/** Keeps the screen on. The browser drops the lock whenever the page is hidden. */
export class WakeLock {
  private sentinel: WakeLockSentinel | null = null
  private wanted = false

  constructor(private readonly onChange: (active: boolean) => void) {}

  start(): void {
    this.wanted = true
    document.addEventListener('visibilitychange', this.acquire)
    void this.acquire()
  }

  stop(): void {
    this.wanted = false
    document.removeEventListener('visibilitychange', this.acquire)
    void this.sentinel?.release()
    this.sentinel = null
  }

  private readonly acquire = async (): Promise<void> => {
    if (!this.wanted || document.visibilityState !== 'visible') return
    if (this.sentinel && !this.sentinel.released) return
    try {
      const sentinel = await navigator.wakeLock.request('screen')
      if (!this.wanted) {
        await sentinel.release()
        return
      }
      this.sentinel = sentinel
      sentinel.addEventListener('release', () => this.onChange(false))
      this.onChange(true)
    } catch {
      // Unsupported, or refused, for example in low power mode.
      this.onChange(false)
    }
  }
}
