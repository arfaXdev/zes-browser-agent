import type {
  AgentEventLevel,
  AgentEventType,
  AgentSeverity
} from "./types"

const SEVERITY_ORDER: Record<AgentSeverity, number> = {
  info: 0,
  warning: 1,
  error: 2,
  critical: 3
}

export const severityRank = (s: AgentSeverity) => SEVERITY_ORDER[s] ?? 0

export const meetsSeverity = (
  severity: AgentSeverity,
  minimum: AgentSeverity
) => severityRank(severity) >= severityRank(minimum)

/**
 * Classify an event into one of the four frost buckets:
 *   critical/error -> red, warning -> orange, info -> blue
 */
export const classifySeverity = (input: {
  type: AgentEventType
  level: AgentEventLevel
  message?: string
  status?: number
}): AgentSeverity => {
  const { type, level, message = "", status } = input

  if (type === "uncaughtException" || type === "unhandledRejection") {
    return "critical"
  }

  if (type === "networkError") {
    if (typeof status === "number" && status >= 500) return "critical"
    if (typeof status === "number" && status >= 400) return "error"
    return "error"
  }

  if (type === "cspViolation") return "error"
  if (type === "resourceError") return "error"

  if (level === "error") {
    // A handful of console.error patterns are effectively fatal.
    if (
      /uncaught|cannot read|is not a function|is not defined|failed to fetch|network error|chunkloaderror|hydration failed/i.test(
        message
      )
    ) {
      return "critical"
    }
    return "error"
  }

  if (level === "warn") return "warning"
  return "info"
}

/** Frost palette variant for a severity. */
export const severityFrost = (
  severity: AgentSeverity
): "red" | "orange" | "blue" | "green" => {
  switch (severity) {
    case "critical":
    case "error":
      return "red"
    case "warning":
      return "orange"
    default:
      return "blue"
  }
}

export const severityLabel = (severity: AgentSeverity) => {
  switch (severity) {
    case "critical":
      return "Critical"
    case "error":
      return "Error"
    case "warning":
      return "Warning"
    default:
      return "Info"
  }
}
