import { describe, expect, it } from "vitest"
import { RateLimiter } from "../src/rate-limit.js"

describe("RateLimiter", () => {
  it("allows up to the limit then drops", () => {
    const limiter = new RateLimiter(3, 1_000)
    const now = 10_000

    expect(limiter.tryConsume(now)).toBe(true)
    expect(limiter.tryConsume(now)).toBe(true)
    expect(limiter.tryConsume(now)).toBe(true)
    expect(limiter.tryConsume(now)).toBe(false)
    expect(limiter.dropped).toBe(1)
  })

  it("slides the window forward", () => {
    const limiter = new RateLimiter(2, 1_000)

    expect(limiter.tryConsume(0)).toBe(true)
    expect(limiter.tryConsume(500)).toBe(true)
    expect(limiter.tryConsume(600)).toBe(false)

    // The first token ages out at t=1001.
    expect(limiter.tryConsume(1_001)).toBe(true)
    expect(limiter.tryConsume(1_002)).toBe(false)
  })

  it("reports remaining capacity", () => {
    const limiter = new RateLimiter(5, 1_000)
    expect(limiter.remaining(0)).toBe(5)
    limiter.tryConsume(0)
    limiter.tryConsume(0)
    expect(limiter.remaining(0)).toBe(3)
    expect(limiter.remaining(2_000)).toBe(5)
  })

  it("treats a zero or negative limit as unlimited", () => {
    const off = new RateLimiter(0, 1_000)
    for (let i = 0; i < 100; i++) expect(off.tryConsume(0)).toBe(true)
    expect(off.remaining(0)).toBe(Infinity)
    expect(off.dropped).toBe(0)
  })

  it("clears state on reset", () => {
    const limiter = new RateLimiter(1, 1_000)
    limiter.tryConsume(0)
    limiter.tryConsume(0)
    expect(limiter.dropped).toBe(1)

    limiter.reset()
    expect(limiter.dropped).toBe(0)
    expect(limiter.tryConsume(0)).toBe(true)
  })
})
