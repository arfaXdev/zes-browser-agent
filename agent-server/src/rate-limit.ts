/** Sliding-window rate limiter (shared shape with the extension's version). */
export class RateLimiter {
  private timestamps: number[] = []
  private droppedCount = 0

  constructor(
    private limit: number,
    private windowMs = 60_000
  ) {}

  get dropped() {
    return this.droppedCount
  }

  tryConsume(now = Date.now()): boolean {
    if (!this.limit || this.limit <= 0) return true

    const cutoff = now - this.windowMs
    while (this.timestamps.length && this.timestamps[0]! < cutoff) {
      this.timestamps.shift()
    }

    if (this.timestamps.length >= this.limit) {
      this.droppedCount++
      return false
    }

    this.timestamps.push(now)
    return true
  }

  remaining(now = Date.now()): number {
    if (!this.limit || this.limit <= 0) return Infinity
    const cutoff = now - this.windowMs
    return Math.max(
      0,
      this.limit - this.timestamps.filter((t) => t >= cutoff).length
    )
  }

  reset() {
    this.timestamps = []
    this.droppedCount = 0
  }
}
