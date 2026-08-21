/**
 * Sliding-window rate limiter (Phase 6) — protects the local agent and any
 * downstream LLM API from a page that error-loops.
 */
export class RateLimiter {
  private timestamps: number[] = []
  private droppedCount = 0

  constructor(
    private limitPerMinute: number,
    private windowMs = 60_000
  ) {}

  setLimit(limitPerMinute: number) {
    this.limitPerMinute = limitPerMinute
  }

  get dropped() {
    return this.droppedCount
  }

  resetDropped() {
    this.droppedCount = 0
  }

  /** @returns true when the caller may proceed. */
  tryConsume(now = Date.now()): boolean {
    if (!this.limitPerMinute || this.limitPerMinute <= 0) return true

    const cutoff = now - this.windowMs
    // Drop expired entries from the front of the window.
    while (this.timestamps.length && this.timestamps[0] < cutoff) {
      this.timestamps.shift()
    }

    if (this.timestamps.length >= this.limitPerMinute) {
      this.droppedCount++
      return false
    }

    this.timestamps.push(now)
    return true
  }

  remaining(now = Date.now()): number {
    if (!this.limitPerMinute || this.limitPerMinute <= 0) return Infinity
    const cutoff = now - this.windowMs
    const active = this.timestamps.filter((t) => t >= cutoff).length
    return Math.max(0, this.limitPerMinute - active)
  }

  reset() {
    this.timestamps = []
    this.droppedCount = 0
  }
}
