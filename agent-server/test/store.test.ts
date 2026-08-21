import { describe, expect, it } from "vitest"
import { EventStore } from "../src/store.js"
import { makeEvent } from "./helpers.js"

describe("EventStore", () => {
  it("keeps newest events first and honours capacity", () => {
    const store = new EventStore(3)
    const events = [1, 2, 3, 4, 5].map((n) =>
      makeEvent({ id: `e${n}`, message: `m${n}` })
    )
    events.forEach((e) => store.add([e]))

    const list = store.list()
    expect(list).toHaveLength(3)
    expect(list.map((e) => e.id)).toEqual(["e5", "e4", "e3"])
  })

  it("merges a re-sent event instead of duplicating it", () => {
    const store = new EventStore(10)
    store.add([makeEvent({ id: "dup", count: 1 })])
    store.add([makeEvent({ id: "dup", count: 4 })])

    expect(store.list()).toHaveLength(1)
    expect(store.get("dup")?.count).toBe(4)
  })

  it("filters by tab and severity", () => {
    const store = new EventStore(10)
    store.add([
      makeEvent({ id: "a", tabId: 1, severity: "critical" }),
      makeEvent({ id: "b", tabId: 2, severity: "warning" }),
      makeEvent({ id: "c", tabId: 1, severity: "warning" })
    ])

    expect(store.list({ tabId: 1 }).map((e) => e.id).sort()).toEqual(["a", "c"])
    expect(store.list({ severity: "warning" })).toHaveLength(2)
    expect(store.list({ limit: 1 })).toHaveLength(1)
  })

  it("finds related events by tab or page url, excluding itself", () => {
    const store = new EventStore(10)
    const target = makeEvent({ id: "target", tabId: 9 })
    store.add([
      target,
      makeEvent({ id: "same-tab", tabId: 9 }),
      makeEvent({
        id: "same-url",
        tabId: 99,
        source: { url: target.source.url }
      }),
      makeEvent({
        id: "unrelated",
        tabId: 42,
        source: { url: "https://other.test/" }
      })
    ])

    const related = store.related(target).map((e) => e.id)
    expect(related).toContain("same-tab")
    expect(related).toContain("same-url")
    expect(related).not.toContain("unrelated")
    expect(related).not.toContain("target")
  })

  it("attaches an analysis to its event", () => {
    const store = new EventStore(10)
    store.add([makeEvent({ id: "with-analysis" })])
    store.setAnalysis({
      eventId: "with-analysis",
      summary: "It broke",
      suggestions: [],
      createdAt: Date.now()
    })

    expect(store.get("with-analysis")?.analysis?.summary).toBe("It broke")
    expect(store.getAnalysis("with-analysis")).toBeDefined()
  })

  it("counts occurrences rather than rows in stats", () => {
    const store = new EventStore(10)
    store.add([
      makeEvent({ id: "s1", severity: "critical", count: 3 }),
      makeEvent({ id: "s2", severity: "warning", count: 2 }),
      makeEvent({
        id: "s3",
        severity: "error",
        type: "networkError",
        count: 1
      })
    ])

    const stats = store.stats()
    expect(stats.total).toBe(6)
    expect(stats.critical).toBe(3)
    expect(stats.warnings).toBe(2)
    expect(stats.network).toBe(1)
    expect(stats.unique).toBe(3)
  })

  it("clears everything", () => {
    const store = new EventStore(10)
    store.add([makeEvent()])
    store.addResult({
      command: "click",
      ok: true,
      durationMs: 1,
      timestamp: Date.now()
    })
    store.clear()

    expect(store.list()).toHaveLength(0)
    expect(store.listResults()).toHaveLength(0)
    expect(store.stats().total).toBe(0)
  })
})
