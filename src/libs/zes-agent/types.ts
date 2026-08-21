/**
 * ZES Browser Agent — shared type definitions.
 *
 * These types are used by:
 *   - the MAIN-world console hook (content script)
 *   - the ISOLATED-world relay (content script)
 *   - the background bridge (service worker)
 *   - the DevTools panel UI
 *   - the local agent server (mirrored in `agent-server/src/protocol.ts`)
 */

export const ZES_PROTOCOL_VERSION = 1

/* -------------------------------------------------------------------------- */
/* Events                                                                      */
/* -------------------------------------------------------------------------- */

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

/** Normalised severity used for smart filtering and UI grouping. */
export type AgentSeverity = "critical" | "error" | "warning" | "info"

export interface AgentEventSource {
  /** Page URL the event originated from. */
  url?: string
  /** Script file, when known. */
  filename?: string
  lineno?: number
  colno?: number
}

export interface AgentEvent {
  /** Stable unique id (uuid-ish). */
  id: string
  /** Group id — identical for repeated occurrences of the same problem. */
  fingerprint: string
  type: AgentEventType
  level: AgentEventLevel
  severity: AgentSeverity
  message: string
  /** Structured console arguments, JSON-safe. */
  args?: string[]
  stack?: string
  source: AgentEventSource
  /** Browser tab the event belongs to (filled in by the background bridge). */
  tabId?: number
  frameId?: number
  /** Page title, for nicer panel rendering. */
  pageTitle?: string
  userAgent?: string
  timestamp: number
  /** How many times this fingerprint has been seen (>=1). */
  count: number
  /** Network-specific extras. */
  network?: {
    method?: string
    status?: number
    statusText?: string
    mimeType?: string
    /** Truncated response body. */
    body?: string
    durationMs?: number
    requestHeaders?: Record<string, string>
    initiator?: string
  }
  /** Set when the event has been forwarded to the local agent. */
  forwarded?: boolean
  /** Populated when the agent replies with an analysis. */
  analysis?: AgentAnalysis
}

export interface AgentAnalysisSuggestion {
  title: string
  detail?: string
  /** Optional automation the user (or agent) can run to act on the suggestion. */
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

/* -------------------------------------------------------------------------- */
/* Automation commands                                                         */
/* -------------------------------------------------------------------------- */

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

/** Commands that mutate page/browser state and are gated behind consent. */
export const MUTATING_COMMANDS: AgentCommandName[] = [
  "click",
  "fill",
  "setValue",
  "submit",
  "navigate",
  "reload",
  "back",
  "openTab",
  "closeTab",
  "evaluate"
]

/** Commands considered dangerous — always off unless explicitly enabled. */
export const DANGEROUS_COMMANDS: AgentCommandName[] = ["evaluate"]

export interface AgentCommandRequest {
  /** Id echoed back on the result so the agent can correlate. */
  commandId?: string
  command: AgentCommandName
  params?: Record<string, any>
  /** Target a specific tab; defaults to the active tab. */
  tabId?: number
}

export interface AgentCommandResult {
  commandId?: string
  command: AgentCommandName
  ok: boolean
  result?: any
  error?: string
  tabId?: number
  durationMs: number
  timestamp: number
}

/* -------------------------------------------------------------------------- */
/* Wire protocol (extension <-> local agent server)                            */
/* -------------------------------------------------------------------------- */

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

/* -------------------------------------------------------------------------- */
/* Settings                                                                    */
/* -------------------------------------------------------------------------- */

export type ConnectionStatus =
  | "disabled"
  | "disconnected"
  | "connecting"
  | "connected"
  | "error"

export interface AgentSettings {
  /** Master switch — nothing is captured or sent while false. */
  enabled: boolean
  /** User has explicitly consented to relaying page data to the local agent. */
  consentGranted: boolean
  /** ws:// endpoint of the local agent. */
  agentUrl: string
  /** Shared secret; must match the server's token when the server sets one. */
  token: string
  /** Auto-connect the WebSocket when the service worker boots. */
  autoConnect: boolean
  /** Minimum severity that gets relayed to the agent. */
  minSeverity: AgentSeverity
  /** Also relay plain console.log/info/debug (noisy). */
  captureConsoleLogs: boolean
  /** Capture failed network requests from the DevTools network panel. */
  captureNetwork: boolean
  /** Collapse repeated identical events instead of sending each one. */
  dedupe: boolean
  /** Max events relayed per minute (0 = unlimited). */
  maxEventsPerMinute: number
  /** Max events kept in the in-memory ring buffer. */
  bufferSize: number
  /** Only capture on these origins (glob-ish, empty = all). */
  allowedOrigins: string[]
  /** Never capture on these origins (takes precedence). */
  blockedOrigins: string[]
  /** Automation commands the agent is allowed to run. */
  allowedCommands: AgentCommandName[]
  /** Require a manual click in the panel before a mutating command runs. */
  requireApproval: boolean
  /** Redact values that look like secrets before relaying. */
  redactSecrets: boolean
}

export const DEFAULT_AGENT_SETTINGS: AgentSettings = {
  enabled: false,
  consentGranted: false,
  agentUrl: "ws://127.0.0.1:5051",
  token: "",
  autoConnect: true,
  minSeverity: "warning",
  captureConsoleLogs: false,
  captureNetwork: true,
  dedupe: true,
  maxEventsPerMinute: 120,
  bufferSize: 500,
  allowedOrigins: [],
  blockedOrigins: ["chrome://*", "chrome-extension://*", "about:*"],
  allowedCommands: [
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
    "highlight",
    "listTabs",
    "activateTab",
    "openTab",
    "log",
    "clearEvents"
  ],
  requireApproval: true,
  redactSecrets: true
}

/* -------------------------------------------------------------------------- */
/* Panel <-> background messaging                                              */
/* -------------------------------------------------------------------------- */

export interface AgentStats {
  total: number
  critical: number
  errors: number
  warnings: number
  info: number
  network: number
  forwarded: number
  dropped: number
  analyses: number
}

export interface AgentSnapshot {
  status: ConnectionStatus
  statusDetail?: string
  settings: AgentSettings
  events: AgentEvent[]
  stats: AgentStats
  pendingApprovals: AgentCommandRequest[]
  commandLog: AgentCommandResult[]
  connectedAt?: number
  serverInfo?: string
}

export type PanelToBackgroundMessage =
  | { type: "zes:panel:hello"; tabId?: number }
  | { type: "zes:panel:getSnapshot"; tabId?: number }
  | { type: "zes:panel:updateSettings"; settings: Partial<AgentSettings> }
  | { type: "zes:panel:connect" }
  | { type: "zes:panel:disconnect" }
  | { type: "zes:panel:clear"; tabId?: number }
  | { type: "zes:panel:runCommand"; request: AgentCommandRequest }
  | { type: "zes:panel:approve"; commandId: string; approved: boolean }
  | { type: "zes:panel:analyze"; eventId: string }
  | { type: "zes:panel:export"; tabId?: number }

export type BackgroundToPanelMessage =
  | { type: "zes:bg:snapshot"; snapshot: AgentSnapshot }
  | { type: "zes:bg:events"; events: AgentEvent[]; stats: AgentStats }
  | { type: "zes:bg:status"; status: ConnectionStatus; detail?: string }
  | { type: "zes:bg:command"; result: AgentCommandResult }
  | { type: "zes:bg:approval"; request: AgentCommandRequest }
  | { type: "zes:bg:analysis"; analysis: AgentAnalysis }
  | { type: "zes:bg:settings"; settings: AgentSettings }

/** Message sent by the isolated-world relay content script. */
export interface RelayEventMessage {
  type: "zes:agent:event"
  payload: Omit<AgentEvent, "tabId" | "frameId">
}

export const ZES_PORT_NAME = "zes-agent-panel"
export const ZES_BRIDGE_MESSAGE = "zes:agent:event"
export const ZES_MAIN_WORLD_CHANNEL = "__ZES_AGENT__"
