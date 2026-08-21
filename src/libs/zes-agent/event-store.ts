import { computeFingerprint, makeId } from "./fingerprint"
import { classifySeverity } from "./severity"
import type { AgentEvent, AgentStats } from "./types"

/**
 * Bounded, de-duplicating ring buffer of agent events.
 *
 * Lives in the background service worker; the DevTools panel mirrors it via
 * port messages. Repeat occurrences of the same fingerprint bump `count`
 * and move the event to the front instead of appending a new row.
 */
export class EventStore {
  private events: AgentEvent[] = []
  private byFingerprint = new Map<string, AgentEvent>()
  private capacity: number
  private dedupe: boolean
  /** Window in which repeats collapse into the existing row. */
  private dedupeWindowMs = 15_000

  public droppedByRateLimit = 0

  constructor(capacity = 500, dedupe = true) {
    this.capacity = Math.max(20, capacity)
    this.dedupe = dedupe
  }

  configure(capacity: number, dedupe: boolean) {
    this.capacity = Math.max(20, capacity)
    this.dedupe = dedupe
    this.trim()
  }

  /**
   * Insert an event. Returns the stored event plus whether it was a new row
   * (so the UI can decide between "append" and "update").
   */
  add(partial: Partial<AgentEvent> & { message: string }): {
    event: AgentEvent
    isNew: boolean
  } {
    const type = partial.type ?? "console"
    const level = partial.level ?? "error"
    const severity =
      partial.severity ??
      classifySeverity({
        type,
        level,
        message: partial.message,
        status: partial.network?.status
      })

    const fingerprint =
      partial.fingerprint ??
      computeFingerprint({
        type,
        level,
        message: partial.message,
        stack: partial.stack,
        url: partial.source?.url,
        status: partial.network?.status
      })

    const now = partial.timestamp ?? Date.now()

    if (this.dedupe) {
      const existing = this.byFingerprint.get(fingerprint)
      if (existing && now - existing.timestamp <= this.dedupeWindowMs) {
        existing.count += 1
        existing.timestamp = now
        // Move to front (most-recent-first ordering).
        this.events = [existing, ...this.events.filter((e) => e.id !== existing.id)]
        return { event: existing, isNew: false }
      }
    }

    const event: AgentEvent = {
      id: partial.id ?? makeId("evt"),
      fingerprint,
      type,
      level,
      severity,
      message: partial.message,
      args: partial.args,
      stack: partial.stack,
      source: partial.source ?? {},
      tabId: partial.tabId,
      frameId: partial.frameId,
      pageTitle: partial.pageTitle,
      userAgent: partial.userAgent,
      timestamp: now,
      count: partial.count ?? 1,
      network: partial.network,
      forwarded: partial.forwarded ?? false,
      analysis: partial.analysis
    }

    this.events.unshift(event)
    this.byFingerprint.set(fingerprint, event)
    this.trim()

    return { event, isNew: true }
  }

  private trim() {
    if (this.events.length <= this.capacity) return
    const removed = this.events.splice(this.capacity)
    for (const event of removed) {
      if (this.byFingerprint.get(event.fingerprint)?.id === event.id) {
        this.byFingerprint.delete(event.fingerprint)
      }
    }
  }

  get(id: string): AgentEvent | undefined {
    return this.events.find((e) => e.id === id)
  }

  markForwarded(ids: string[]) {
    const set = new Set(ids)
    for (const event of this.events) {
      if (set.has(event.id)) event.forwarded = true
    }
  }

  attachAnalysis(eventId: string, analysis: AgentEvent["analysis"]) {
    const event = this.get(eventId)
    if (event) event.analysis = analysis
    return event
  }

  list(tabId?: number): AgentEvent[] {
    if (tabId == null) return [...this.events]
    return this.events.filter((e) => e.tabId === tabId)
  }

  clear(tabId?: number) {
    if (tabId == null) {
      this.events = []
      this.byFingerprint.clear()
    } else {
      this.events = this.events.filter((e) => e.tabId !== tabId)
      this.byFingerprint.clear()
      for (const event of this.events) {
        this.byFingerprint.set(event.fingerprint, event)
      }
    }
    this.droppedByRateLimit = 0
  }

  stats(tabId?: number): AgentStats {
    const list = this.list(tabId)
    const stats: AgentStats = {
      total: 0,
      critical: 0,
      errors: 0,
      warnings: 0,
      info: 0,
      network: 0,
      forwarded: 0,
      dropped: this.droppedByRateLimit,
      analyses: 0
    }
    for (const event of list) {
      stats.total += event.count
      if (event.severity === "critical") stats.critical += event.count
      else if (event.severity === "error") stats.errors += event.count
      else if (event.severity === "warning") stats.warnings += event.count
      else stats.info += event.count
      if (event.type === "networkError") stats.network += event.count
      if (event.forwarded) stats.forwarded += 1
      if (event.analysis) stats.analyses += 1
    }
    return stats
  }
}
