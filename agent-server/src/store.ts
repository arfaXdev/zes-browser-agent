import type { AgentAnalysis, AgentCommandResult, AgentEvent } from "./protocol.js"

/** Bounded in-memory history. Nothing is persisted to disk by design. */
export class EventStore {
  private events: AgentEvent[] = []
  private analyses = new Map<string, AgentAnalysis>()
  private results: AgentCommandResult[] = []

  constructor(private capacity = 1000) {}

  add(events: AgentEvent[]) {
    for (const event of events) {
      const existing = this.events.find((e) => e.id === event.id)
      if (existing) {
        // Re-sent event — keep the newer count/timestamp.
        Object.assign(existing, event)
        continue
      }
      this.events.unshift(event)
    }
    if (this.events.length > this.capacity) {
      this.events.length = this.capacity
    }
  }

  get(id: string) {
    return this.events.find((e) => e.id === id)
  }

  list(options: { tabId?: number; severity?: string; limit?: number } = {}) {
    let list = this.events
    if (options.tabId != null) list = list.filter((e) => e.tabId === options.tabId)
    if (options.severity) list = list.filter((e) => e.severity === options.severity)
    return options.limit ? list.slice(0, options.limit) : [...list]
  }

  /** Events from the same page, used as LLM context. */
  related(event: AgentEvent, limit = 5) {
    return this.events
      .filter(
        (e) =>
          e.id !== event.id &&
          (e.tabId === event.tabId || e.source.url === event.source.url)
      )
      .slice(0, limit)
  }

  setAnalysis(analysis: AgentAnalysis) {
    this.analyses.set(analysis.eventId, analysis)
    const event = this.get(analysis.eventId)
    if (event) event.analysis = analysis
  }

  getAnalysis(eventId: string) {
    return this.analyses.get(eventId)
  }

  addResult(result: AgentCommandResult) {
    this.results.unshift(result)
    if (this.results.length > 200) this.results.length = 200
  }

  listResults(limit = 50) {
    return this.results.slice(0, limit)
  }

  clear() {
    this.events = []
    this.analyses.clear()
    this.results = []
  }

  stats() {
    const stats = {
      total: 0,
      critical: 0,
      errors: 0,
      warnings: 0,
      info: 0,
      network: 0,
      analysed: this.analyses.size,
      unique: this.events.length
    }
    for (const event of this.events) {
      stats.total += event.count
      if (event.severity === "critical") stats.critical += event.count
      else if (event.severity === "error") stats.errors += event.count
      else if (event.severity === "warning") stats.warnings += event.count
      else stats.info += event.count
      if (event.type === "networkError") stats.network += event.count
    }
    return stats
  }
}
