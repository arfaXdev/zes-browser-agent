import React from "react"
import {
  DEFAULT_AGENT_SETTINGS,
  ZES_PORT_NAME,
  type AgentAnalysis,
  type AgentCommandRequest,
  type AgentCommandResult,
  type AgentEvent,
  type AgentSettings,
  type AgentSnapshot,
  type AgentStats,
  type BackgroundToPanelMessage,
  type ConnectionStatus,
  type PanelToBackgroundMessage
} from "@/libs/zes-agent/types"

const emptyStats: AgentStats = {
  total: 0,
  critical: 0,
  errors: 0,
  warnings: 0,
  info: 0,
  network: 0,
  forwarded: 0,
  dropped: 0,
  analyses: 0
}

export interface ZesAgentState {
  status: ConnectionStatus
  statusDetail?: string
  settings: AgentSettings
  events: AgentEvent[]
  stats: AgentStats
  pendingApprovals: AgentCommandRequest[]
  commandLog: AgentCommandResult[]
  connectedAt?: number
  serverInfo?: string
  ready: boolean
}

/**
 * Long-lived port connection to the background bridge.
 *
 * The background owns all agent state; this hook is a thin mirror plus the
 * action creators the panel needs. Reconnects automatically if the service
 * worker is torn down.
 */
export const useZesAgent = (tabId?: number) => {
  const portRef = React.useRef<chrome.runtime.Port | null>(null)
  const [state, setState] = React.useState<ZesAgentState>({
    status: "disconnected",
    settings: { ...DEFAULT_AGENT_SETTINGS },
    events: [],
    stats: emptyStats,
    pendingApprovals: [],
    commandLog: [],
    ready: false
  })

  const post = React.useCallback((message: PanelToBackgroundMessage) => {
    try {
      portRef.current?.postMessage(message)
    } catch {
      /* port died — the reconnect effect will rebuild it */
    }
  }, [])

  React.useEffect(() => {
    let disposed = false
    let retry: any = null

    const connect = () => {
      if (disposed) return
      const port = chrome.runtime.connect({ name: ZES_PORT_NAME })
      portRef.current = port

      port.onMessage.addListener((message: BackgroundToPanelMessage) => {
        setState((prev) => {
          switch (message.type) {
            case "zes:bg:snapshot": {
              const s: AgentSnapshot = message.snapshot
              return {
                status: s.status,
                statusDetail: s.statusDetail,
                settings: s.settings,
                events: s.events,
                stats: s.stats,
                pendingApprovals: s.pendingApprovals,
                commandLog: s.commandLog,
                connectedAt: s.connectedAt,
                serverInfo: s.serverInfo,
                ready: true
              }
            }
            case "zes:bg:events":
              return {
                ...prev,
                events:
                  tabId == null
                    ? message.events
                    : message.events.filter(
                        (e) => e.tabId == null || e.tabId === tabId
                      ),
                stats: message.stats
              }
            case "zes:bg:status":
              return {
                ...prev,
                status: message.status,
                statusDetail: message.detail
              }
            case "zes:bg:settings":
              return { ...prev, settings: message.settings }
            case "zes:bg:approval":
              return {
                ...prev,
                pendingApprovals: [
                  message.request,
                  ...prev.pendingApprovals.filter(
                    (r) => r.commandId !== message.request.commandId
                  )
                ]
              }
            case "zes:bg:command":
              return {
                ...prev,
                commandLog: [message.result, ...prev.commandLog].slice(0, 100),
                pendingApprovals: prev.pendingApprovals.filter(
                  (r) => r.commandId !== message.result.commandId
                )
              }
            case "zes:bg:analysis":
              return {
                ...prev,
                events: prev.events.map((e) =>
                  e.id === message.analysis.eventId
                    ? { ...e, analysis: message.analysis as AgentAnalysis }
                    : e
                )
              }
            default:
              return prev
          }
        })
      })

      port.onDisconnect.addListener(() => {
        portRef.current = null
        if (!disposed) retry = setTimeout(connect, 1_000)
      })

      port.postMessage({ type: "zes:panel:hello", tabId })
    }

    connect()

    return () => {
      disposed = true
      if (retry) clearTimeout(retry)
      try {
        portRef.current?.disconnect()
      } catch {
        /* already gone */
      }
      portRef.current = null
    }
  }, [tabId])

  const actions = React.useMemo(
    () => ({
      refresh: () => post({ type: "zes:panel:getSnapshot", tabId }),
      updateSettings: (settings: Partial<AgentSettings>) => {
        // Optimistic update keeps toggles from feeling laggy.
        setState((prev) => ({
          ...prev,
          settings: { ...prev.settings, ...settings }
        }))
        post({ type: "zes:panel:updateSettings", settings })
      },
      connect: () => post({ type: "zes:panel:connect" }),
      disconnect: () => post({ type: "zes:panel:disconnect" }),
      clear: (scopedTabId?: number) =>
        post({ type: "zes:panel:clear", tabId: scopedTabId }),
      runCommand: (request: AgentCommandRequest) =>
        post({ type: "zes:panel:runCommand", request }),
      approve: (commandId: string, approved: boolean) =>
        post({ type: "zes:panel:approve", commandId, approved }),
      analyze: (eventId: string) => post({ type: "zes:panel:analyze", eventId })
    }),
    [post, tabId]
  )

  return { ...state, ...actions }
}
