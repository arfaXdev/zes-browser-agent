import type { AgentEvent } from "./types"

export const relativeTime = (ts: number, now = Date.now()): string => {
  const diff = Math.max(0, now - ts)
  if (diff < 1_000) return "just now"
  if (diff < 60_000) return `${Math.floor(diff / 1_000)}s ago`
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return `${Math.floor(diff / 86_400_000)}d ago`
}

export const clockTime = (ts: number): string => {
  const d = new Date(ts)
  const pad = (n: number, size = 2) => String(n).padStart(size, "0")
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(
    d.getMilliseconds(),
    3
  )}`
}

export const shortUrl = (url?: string, max = 48): string => {
  if (!url) return ""
  try {
    const u = new URL(url)
    const path = `${u.pathname}${u.search}`
    const label = `${u.host}${path === "/" ? "" : path}`
    return label.length > max ? `${label.slice(0, max - 1)}…` : label
  } catch {
    return url.length > max ? `${url.slice(0, max - 1)}…` : url
  }
}

export const fileLocation = (event: AgentEvent): string => {
  const { filename, lineno, colno } = event.source
  if (!filename) return ""
  const short = filename.split("/").pop() || filename
  if (lineno == null) return short
  return colno == null ? `${short}:${lineno}` : `${short}:${lineno}:${colno}`
}

export const eventTypeLabel = (event: AgentEvent): string => {
  switch (event.type) {
    case "uncaughtException":
      return "Uncaught"
    case "unhandledRejection":
      return "Rejection"
    case "networkError":
      return `HTTP ${event.network?.status ?? "ERR"}`
    case "cspViolation":
      return "CSP"
    case "resourceError":
      return "Resource"
    case "performance":
      return "Perf"
    case "lifecycle":
      return "Lifecycle"
    default:
      return event.level.toUpperCase()
  }
}

/** Human-readable, LLM-friendly plain-text rendering of an event. */
export const eventToText = (event: AgentEvent): string => {
  const lines: string[] = []
  lines.push(`[${new Date(event.timestamp).toISOString()}] ${event.severity.toUpperCase()} ${eventTypeLabel(event)}`)
  lines.push(event.message)
  if (event.count > 1) lines.push(`(seen ${event.count}×)`)
  if (event.source.url) lines.push(`page: ${event.source.url}`)
  const loc = fileLocation(event)
  if (loc) lines.push(`at: ${loc}`)
  if (event.network) {
    lines.push(
      `request: ${event.network.method ?? "GET"} ${event.network.status ?? "?"} ${
        event.network.statusText ?? ""
      }`.trim()
    )
    if (event.network.body) {
      lines.push(`body: ${event.network.body.slice(0, 500)}`)
    }
  }
  if (event.stack) lines.push(`stack:\n${event.stack}`)
  return lines.join("\n")
}

export const exportEvents = (events: AgentEvent[]) =>
  JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      count: events.length,
      events
    },
    null,
    2
  )
