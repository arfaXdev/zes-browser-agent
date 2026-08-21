import { describe, expect, it } from "vitest"
import { HeuristicProvider } from "../src/providers/heuristic.js"
import { makeEvent } from "./helpers.js"

const provider = new HeuristicProvider()
const analyse = (message: string, extra = {}) =>
  provider.analyze({ event: makeEvent({ message, ...extra }) })

describe("HeuristicProvider", () => {
  it("is always ready and identifies itself", () => {
    expect(provider.ready).toBe(true)
    expect(provider.name).toBe("heuristic")
    expect(provider.model).toBe("rules-v1")
  })

  it("echoes back the event id", async () => {
    const event = makeEvent({ id: "abc123", message: "boom" })
    const analysis = await provider.analyze({ event })
    expect(analysis.eventId).toBe("abc123")
  })

  it.each([
    ["Cannot read properties of undefined (reading 'name')", /undefined or null/i],
    ["TypeError: foo.bar is not a function", /called as a function/i],
    ["ReferenceError: process is not defined", /does not exist in scope/i],
    ["TypeError: Failed to fetch", /never completed/i],
    ["ChunkLoadError: Loading chunk 42 failed", /chunk/i],
    ["Hydration failed because the initial UI does not match", /hydration|did not match/i],
    ["Refused to load the script because it violates Content Security Policy", /content security policy/i],
    ["RangeError: Maximum call stack size exceeded", /recursion/i]
  ])("matches %s", async (message, expected) => {
    const analysis = await analyse(message)
    expect(analysis.summary + " " + analysis.rootCause).toMatch(expected)
    expect(analysis.confidence).toBeGreaterThan(0.5)
    expect(analysis.suggestions.length).toBeGreaterThan(0)
  })

  it("degrades gracefully on an unknown message", async () => {
    const analysis = await analyse("Widget flarbed unexpectedly")
    expect(analysis.confidence).toBeLessThanOrEqual(0.2)
    expect(analysis.rootCause).toMatch(/LLM provider/i)
  })

  it.each([
    [0, /before a response/i],
    [401, /unauthorised/i],
    [403, /unauthorised/i],
    [404, /does not exist/i],
    [429, /rate limited/i],
    [503, /server returned an error/i]
  ])("gives status-specific advice for %i", async (status, expected) => {
    const analysis = await provider.analyze({
      event: makeEvent({
        type: "networkError",
        message: `GET /api failed with ${status}`,
        network: { method: "GET", status }
      })
    })
    expect(analysis.summary).toMatch(expected)
    expect(analysis.suggestions.length).toBeGreaterThan(0)
  })

  it("prefers the network path over message rules for network errors", async () => {
    const analysis = await provider.analyze({
      event: makeEvent({
        type: "networkError",
        message: "Failed to fetch",
        network: { status: 404 }
      })
    })
    expect(analysis.summary).toMatch(/404/)
  })

  it("keeps confidence within 0..1 for every rule", async () => {
    const messages = [
      "Cannot read properties of null (reading 'x')",
      "x is not a function",
      "y is not defined",
      "Failed to fetch",
      "unknown gibberish"
    ]
    for (const message of messages) {
      const { confidence } = await analyse(message)
      expect(confidence).toBeGreaterThanOrEqual(0)
      expect(confidence).toBeLessThanOrEqual(1)
    }
  })
})
