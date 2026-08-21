import { describe, expect, it } from "vitest"
import {
  buildUserPrompt,
  normaliseAnalysis,
  parseAnalysisJson
} from "../src/providers/prompt.js"
import { makeEvent } from "./helpers.js"

describe("parseAnalysisJson", () => {
  it("parses a clean JSON object", () => {
    const raw = parseAnalysisJson(
      '{"summary":"Null deref","confidence":0.8,"suggestions":[{"title":"Guard it"}]}'
    )
    expect(raw.summary).toBe("Null deref")
    expect(raw.confidence).toBe(0.8)
    expect(raw.suggestions?.[0]?.title).toBe("Guard it")
  })

  it("strips markdown fences", () => {
    const raw = parseAnalysisJson('```json\n{"summary":"Fenced"}\n```')
    expect(raw.summary).toBe("Fenced")
  })

  it("extracts JSON embedded in prose", () => {
    const raw = parseAnalysisJson(
      'Sure! Here you go:\n{"summary":"Embedded","rootCause":"x"}\nHope that helps.'
    )
    expect(raw.summary).toBe("Embedded")
    expect(raw.rootCause).toBe("x")
  })

  it("handles braces inside strings", () => {
    const raw = parseAnalysisJson('{"summary":"use {} not [] here"}')
    expect(raw.summary).toBe("use {} not [] here")
  })

  it("handles escaped quotes inside strings", () => {
    const raw = parseAnalysisJson('{"summary":"he said \\"hi\\" loudly"}')
    expect(raw.summary).toBe('he said "hi" loudly')
  })

  it("falls back to plain prose as the summary", () => {
    const raw = parseAnalysisJson("I could not determine the cause.")
    expect(raw.summary).toBe("I could not determine the cause.")
  })

  it("never returns an empty summary", () => {
    expect(parseAnalysisJson("   ").summary.length).toBeGreaterThan(0)
  })
})

describe("normaliseAnalysis", () => {
  const meta = { eventId: "e1", provider: "test", model: "m1" }

  it("clamps confidence into 0..1", () => {
    expect(normaliseAnalysis({ summary: "s", confidence: 5 }, meta).confidence).toBe(1)
    expect(normaliseAnalysis({ summary: "s", confidence: -2 }, meta).confidence).toBe(0)
    expect(
      normaliseAnalysis({ summary: "s", confidence: "high" as never }, meta).confidence
    ).toBeUndefined()
  })

  it("caps suggestions at six and coerces their fields", () => {
    const analysis = normaliseAnalysis(
      {
        summary: "s",
        suggestions: Array.from({ length: 12 }, (_, i) => ({ title: `t${i}` }))
      },
      meta
    )
    expect(analysis.suggestions).toHaveLength(6)
    expect(analysis.suggestions[0]?.title).toBe("t0")
  })

  it("truncates very long summaries", () => {
    const analysis = normaliseAnalysis({ summary: "x".repeat(5_000) }, meta)
    expect(analysis.summary.length).toBe(2_000)
  })

  it("tolerates a missing suggestions array", () => {
    const analysis = normaliseAnalysis({ summary: "s" }, meta)
    expect(analysis.suggestions).toEqual([])
    expect(analysis.eventId).toBe("e1")
    expect(analysis.provider).toBe("test")
  })
})

describe("buildUserPrompt", () => {
  it("includes the message, page and location", () => {
    const prompt = buildUserPrompt(
      makeEvent({
        message: "Cannot read properties of undefined",
        source: {
          url: "https://shop.test/cart",
          filename: "cart.js",
          lineno: 42,
          colno: 7
        }
      })
    )

    expect(prompt).toContain("Cannot read properties of undefined")
    expect(prompt).toContain("https://shop.test/cart")
    expect(prompt).toContain("cart.js:42:7")
  })

  it("summarises network detail", () => {
    const prompt = buildUserPrompt(
      makeEvent({
        type: "networkError",
        network: { method: "POST", status: 500, statusText: "Server Error" }
      })
    )
    expect(prompt).toContain("POST")
    expect(prompt).toContain("500")
  })

  it("adds related errors but never the event itself", () => {
    const event = makeEvent({ id: "self", message: "primary failure" })
    const prompt = buildUserPrompt(event, [
      event,
      makeEvent({ id: "other", message: "secondary failure" })
    ])

    expect(prompt).toContain("secondary failure")
    expect(prompt.match(/primary failure/g)).toHaveLength(1)
  })

  it("caps related context at five entries", () => {
    const event = makeEvent({ id: "main" })
    const related = Array.from({ length: 20 }, (_, i) =>
      makeEvent({ id: `r${i}`, message: `related-${i}` })
    )
    const prompt = buildUserPrompt(event, related)

    expect(prompt).toContain("related-0")
    expect(prompt).not.toContain("related-9")
  })

  it("truncates enormous stacks", () => {
    const stack = Array.from({ length: 200 }, (_, i) => `  at frame${i}`).join("\n")
    const prompt = buildUserPrompt(makeEvent({ stack }))

    expect(prompt).toContain("frame0")
    expect(prompt).not.toContain("frame99")
  })
})
