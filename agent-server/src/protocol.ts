/**
 * Wire protocol shared with the browser extension.
 *
 * MUST stay in sync with `src/libs/zes-agent/types.ts`. If you change a message
 * shape here, change it there too and bump ZES_PROTOCOL_VERSION on both sides.
 */

export const ZES_PROTOCOL_VERSION = 1

export type AgentEventType =
  | "console"
  | "uncaughtException"
  | "unhandledRejection"
  | "networkError"
  | "cspViolation"
  | "resourceError"
  | "performance"
  | "lifecycle"

export type AgentEventLevel = "debug" | "log" | "info" | "warn" | "error"
export type AgentSeverity = "critical" | "error" | "warning" | "info"

export interface AgentEventSource {
  url?: string
  filename?: string
  lineno?: number
  colno?: number
}

export interface AgentEvent {
  id: string
  fingerprint: string
  type: AgentEventType
  level: AgentEventLevel
  severity: AgentSeverity
  message: string
  args?: string[]
  stack?: string
  source: AgentEventSource
  tabId?: number
  frameId?: number
  pageTitle?: string
  userAgent?: string
  timestamp: number
  count: number
  network?: {
    method?: string
    status?: number
    statusText?: string
    mimeType?: string
    body?: string
    durationMs?: number
    requestHeaders?: Record<string, string>
    initiator?: string
  }
  forwarded?: boolean
  analysis?: AgentAnalysis
}

export const AGENT_COMMANDS = [
  "click",
  "fill",
  "setValue",
  "submit",
  "navigate",
  "reload",
  "back",
  "scrollTo",
  "waitForSelector",
  "getPageContent",
  "getDom",
  "querySelectorAll",
  "screenshot",
  "highlight",
  "listTabs",
  "activateTab",
  "openTab",
  "closeTab",
  "clearEvents",
  "log",
  "evaluate"
] as const

export type AgentCommandName = (typeof AGENT_COMMANDS)[number]

export interface AgentCommandRequest {
  commandId?: string
  command: AgentCommandName
  params?: Record<string, unknown>
  tabId?: number
}

export interface AgentCommandResult {
  commandId?: string
  command: AgentCommandName
  ok: boolean
  result?: unknown
  error?: string
  tabId?: number
  durationMs: number
  timestamp: number
}

export interface AgentAnalysisSuggestion {
  title: string
  detail?: string
  command?: AgentCommandRequest
}

export interface AgentAnalysis {
  eventId: string
  summary: string
  rootCause?: string
  confidence?: number
  provider?: string
  model?: string
  suggestions: AgentAnalysisSuggestion[]
  createdAt: number
}

export interface WireEnvelope {
  v: number
  id: string
  ts: number
}

export type ExtensionToServerMessage = WireEnvelope &
  (
    | {
        type: "register"
        extensionId: string
        token?: string
        client: "extension"
        capabilities: AgentCommandName[]
        userAgent?: string
      }
    | { type: "events"; events: AgentEvent[] }
    | { type: "command.result"; result: AgentCommandResult }
    | { type: "analysis.request"; event: AgentEvent }
    | { type: "pong" }
  )

export type ServerToExtensionMessage = WireEnvelope &
  (
    | { type: "registered"; sessionId: string; server: string }
    | { type: "command"; request: AgentCommandRequest }
    | { type: "analysis"; analysis: AgentAnalysis }
    | { type: "ping" }
    | { type: "error"; message: string; code?: string }
  )

let counter = 0

/** Wraps a payload in the transport envelope. */
export const envelope = <T extends { type: string }>(
  payload: T
): T & WireEnvelope => ({
  v: ZES_PROTOCOL_VERSION,
  id: `srv_${Date.now().toString(36)}_${(counter++).toString(36)}`,
  ts: Date.now(),
  ...payload
})

/** Narrow an untrusted parsed JSON value into a client message. */
export const parseClientMessage = (
  raw: unknown
): ExtensionToServerMessage | null => {
  if (!raw || typeof raw !== "object") return null
  const msg = raw as Record<string, unknown>
  if (typeof msg.type !== "string") return null

  switch (msg.type) {
    case "register":
      return typeof msg.extensionId === "string"
        ? (msg as unknown as ExtensionToServerMessage)
        : null
    case "events":
      return Array.isArray(msg.events)
        ? (msg as unknown as ExtensionToServerMessage)
        : null
    case "command.result":
      return msg.result && typeof msg.result === "object"
        ? (msg as unknown as ExtensionToServerMessage)
        : null
    case "analysis.request":
      return msg.event && typeof msg.event === "object"
        ? (msg as unknown as ExtensionToServerMessage)
        : null
    case "pong":
      return msg as unknown as ExtensionToServerMessage
    default:
      return null
  }
}
