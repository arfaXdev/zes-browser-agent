/**
 * ZES Browser Agent — background bridge.
 *
 * Single source of truth in the service worker. Responsibilities:
 *   - own the event ring buffer + stats
 *   - own the WebSocket connection to the local agent
 *   - enforce consent, allow-lists, rate limits and approval gates
 *   - execute automation commands and report results back
 *   - fan state out to any connected DevTools panels
 */
import { executeCommand, gateCommand } from "./commands"
import { EventStore } from "./event-store"
import { makeId } from "./fingerprint"
import { RateLimiter } from "./rate-limit"
import { getAgentSettings, setAgentSettings, watchAgentSettings } from "./settings"
import { meetsSeverity } from "./severity"
import { AgentSocket } from "./ws-client"
import {
  DEFAULT_AGENT_SETTINGS,
  ZES_BRIDGE_MESSAGE,
  ZES_PORT_NAME,
  type AgentCommandRequest,
  type AgentCommandResult,
  type AgentEvent,
  type AgentSettings,
  type AgentSnapshot,
  type BackgroundToPanelMessage,
  type ConnectionStatus,
  type PanelToBackgroundMessage,
  type ServerToExtensionMessage
} from "./types"

const MAX_COMMAND_LOG = 100
const MAX_PENDING_APPROVALS = 25
const FLUSH_INTERVAL_MS = 400

export class AgentBridge {
  private store = new EventStore(
    DEFAULT_AGENT_SETTINGS.bufferSize,
    DEFAULT_AGENT_SETTINGS.dedupe
  )
  private limiter = new RateLimiter(DEFAULT_AGENT_SETTINGS.maxEventsPerMinute)
  private settings: AgentSettings = { ...DEFAULT_AGENT_SETTINGS }
  private socket: AgentSocket
  private ports = new Set<chrome.runtime.Port>()
  private pendingApprovals = new Map<string, AgentCommandRequest>()
  private commandLog: AgentCommandResult[] = []
  private statusDetail: string | undefined
  private outbox: AgentEvent[] = []
  private flushTimer: any = null
  private started = false

  constructor() {
    this.socket = new AgentSocket({
      onStatus: (status, detail) => this.handleStatus(status, detail),
      onMessage: (message) => this.handleServerMessage(message)
    })
  }

  /* ------------------------------------------------------------- lifecycle */

  async start() {
    if (this.started) return
    this.started = true

    this.settings = await getAgentSettings()
    this.applySettings(this.settings)

    watchAgentSettings((next) => {
      const wasEnabled = this.settings.enabled
      const urlChanged = next.agentUrl !== this.settings.agentUrl
      const tokenChanged = next.token !== this.settings.token
      this.settings = next
      this.applySettings(next)
      this.broadcast({ type: "zes:bg:settings", settings: next })

      if (!next.enabled || !next.consentGranted) {
        this.socket.shutdown()
        return
      }
      if (!wasEnabled || urlChanged || tokenChanged) {
        this.socket.disconnect("Reconnecting with new settings")
        if (next.autoConnect) this.socket.connect(next.agentUrl, next.token)
      }
    })

    this.registerListeners()

    if (
      this.settings.enabled &&
      this.settings.consentGranted &&
      this.settings.autoConnect
    ) {
      this.socket.connect(this.settings.agentUrl, this.settings.token)
    } else if (!this.settings.enabled) {
      this.statusDetail = "ZES agent is turned off"
    }
  }

  private applySettings(settings: AgentSettings) {
    this.store.configure(settings.bufferSize, settings.dedupe)
    this.limiter.setLimit(settings.maxEventsPerMinute)
  }

  private registerListeners() {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (!message || typeof message !== "object") return

      if (message.type === ZES_BRIDGE_MESSAGE) {
        this.ingest(message.payload, sender)
        sendResponse?.({ ok: true })
        return
      }

      if (message.type === "zes:devtools:event") {
        this.ingest(message.payload, {
          tab: { id: message.tabId } as chrome.tabs.Tab
        } as chrome.runtime.MessageSender)
        sendResponse?.({ ok: true })
        return
      }

      if (typeof message.type === "string" && message.type.startsWith("zes:panel:")) {
        Promise.resolve(this.handlePanelMessage(message, undefined)).then(
          (result) => sendResponse?.(result ?? { ok: true })
        )
        return true
      }
    })

    chrome.runtime.onConnect.addListener((port) => {
      if (port.name !== ZES_PORT_NAME) return
      this.ports.add(port)

      port.onMessage.addListener((message: PanelToBackgroundMessage) => {
        this.handlePanelMessage(message, port)
      })

      port.onDisconnect.addListener(() => {
        this.ports.delete(port)
      })

      port.postMessage({
        type: "zes:bg:snapshot",
        snapshot: this.snapshot()
      } satisfies BackgroundToPanelMessage)
    })

    // Drop events for tabs that no longer exist so the buffer stays relevant.
    chrome.tabs.onRemoved.addListener((tabId) => {
      this.store.clear(tabId)
    })
  }

  /* ---------------------------------------------------------------- ingest */

  private ingest(
    payload: Omit<AgentEvent, "tabId" | "frameId">,
    sender?: chrome.runtime.MessageSender
  ) {
    if (!payload || !this.settings.enabled || !this.settings.consentGranted) return
    if (!meetsSeverity(payload.severity, this.settings.minSeverity)) return

    const { event, isNew } = this.store.add({
      ...payload,
      tabId: sender?.tab?.id,
      frameId: sender?.frameId
    })

    // Repeats within the dedupe window still refresh the panel, but only a
    // brand-new fingerprint (or a big burst) is worth waking the agent for.
    if (isNew || event.count % 10 === 0) {
      this.enqueueForAgent(event)
    }

    this.scheduleFlush()
  }

  private enqueueForAgent(event: AgentEvent) {
    if (!this.socket.isOpen && this.socket.status !== "connecting") return
    if (!this.limiter.tryConsume()) {
      this.store.droppedByRateLimit = this.limiter.dropped
      return
    }
    this.outbox.push(event)
  }

  private scheduleFlush() {
    if (this.flushTimer) return
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null
      this.flush()
    }, FLUSH_INTERVAL_MS)
  }

  private flush() {
    const events = this.outbox.splice(0, this.outbox.length)
    if (events.length) {
      const sent = this.socket.send({ type: "events", events })
      if (sent) this.store.markForwarded(events.map((e) => e.id))
    }

    // Panels always get the refresh, even when the agent is offline.
    this.broadcast({
      type: "zes:bg:events",
      events: this.store.list(),
      stats: this.store.stats()
    })
  }

  /* ------------------------------------------------------- server messages */

  private handleStatus(status: ConnectionStatus, detail?: string) {
    this.statusDetail = detail
    this.broadcast({ type: "zes:bg:status", status, detail })
    this.updateBadge(status)
  }

  private updateBadge(status: ConnectionStatus) {
    try {
      const color =
        status === "connected"
          ? "#22c55e"
          : status === "connecting"
            ? "#f97316"
            : status === "error"
              ? "#ef4444"
              : "#64748b"
      if (status === "connected") {
        chrome.action?.setBadgeBackgroundColor?.({ color })
      }
    } catch {
      /* action API may be unavailable */
    }
  }

  private async handleServerMessage(message: ServerToExtensionMessage) {
    switch (message.type) {
      case "registered": {
        this.statusDetail = `Connected to ${message.server}`
        this.broadcast({
          type: "zes:bg:status",
          status: "connected",
          detail: this.statusDetail
        })
        break
      }

      case "command": {
        await this.handleIncomingCommand(message.request)
        break
      }

      case "analysis": {
        const event = this.store.attachAnalysis(
          message.analysis.eventId,
          message.analysis
        )
        this.broadcast({ type: "zes:bg:analysis", analysis: message.analysis })
        if (event) {
          this.broadcast({
            type: "zes:bg:events",
            events: this.store.list(),
            stats: this.store.stats()
          })
        }
        break
      }

      case "error": {
        this.statusDetail = message.message
        this.broadcast({
          type: "zes:bg:status",
          status: "error",
          detail: message.message
        })
        break
      }
    }
  }

  private async handleIncomingCommand(request: AgentCommandRequest) {
    const commandId = request.commandId ?? makeId("cmd")
    const normalised: AgentCommandRequest = { ...request, commandId }

    const gate = gateCommand(normalised.command, this.settings)

    if (!gate.allowed) {
      this.completeCommand({
        commandId,
        command: normalised.command,
        ok: false,
        error: gate.reason,
        durationMs: 0,
        timestamp: Date.now()
      })
      return
    }

    if (gate.requiresApproval) {
      this.pendingApprovals.set(commandId, normalised)
      if (this.pendingApprovals.size > MAX_PENDING_APPROVALS) {
        const oldest = this.pendingApprovals.keys().next().value
        if (oldest) this.pendingApprovals.delete(oldest)
      }
      this.broadcast({ type: "zes:bg:approval", request: normalised })
      return
    }

    await this.runCommand(normalised)
  }

  private async runCommand(request: AgentCommandRequest) {
    const result = await executeCommand(request)
    this.completeCommand(result)
    return result
  }

  private completeCommand(result: AgentCommandResult) {
    this.commandLog.unshift(result)
    if (this.commandLog.length > MAX_COMMAND_LOG) this.commandLog.pop()
    this.socket.send({ type: "command.result", result })
    this.broadcast({ type: "zes:bg:command", result })
  }

  /* -------------------------------------------------------- panel messages */

  private async handlePanelMessage(
    message: PanelToBackgroundMessage,
    port?: chrome.runtime.Port
  ): Promise<any> {
    switch (message.type) {
      case "zes:panel:hello":
      case "zes:panel:getSnapshot": {
        const snapshot = this.snapshot(message.tabId)
        port?.postMessage({ type: "zes:bg:snapshot", snapshot })
        return { snapshot }
      }

      case "zes:panel:updateSettings": {
        const next = await setAgentSettings(message.settings)
        this.settings = next
        this.applySettings(next)
        this.broadcast({ type: "zes:bg:settings", settings: next })

        if (!next.enabled || !next.consentGranted) {
          this.socket.shutdown()
        } else if (next.autoConnect && !this.socket.isOpen) {
          this.socket.connect(next.agentUrl, next.token)
        }
        return { settings: next }
      }

      case "zes:panel:connect": {
        if (!this.settings.enabled || !this.settings.consentGranted) {
          this.handleStatus(
            "error",
            "Enable the agent and grant consent before connecting"
          )
          return { ok: false }
        }
        this.socket.connect(this.settings.agentUrl, this.settings.token)
        return { ok: true }
      }

      case "zes:panel:disconnect": {
        this.socket.disconnect()
        return { ok: true }
      }

      case "zes:panel:clear": {
        this.store.clear(message.tabId)
        this.limiter.reset()
        this.broadcast({
          type: "zes:bg:events",
          events: this.store.list(),
          stats: this.store.stats()
        })
        return { ok: true }
      }

      case "zes:panel:runCommand": {
        const request: AgentCommandRequest = {
          ...message.request,
          commandId: message.request.commandId ?? makeId("cmd")
        }
        const gate = gateCommand(request.command, this.settings)
        if (!gate.allowed) {
          this.completeCommand({
            commandId: request.commandId,
            command: request.command,
            ok: false,
            error: gate.reason,
            durationMs: 0,
            timestamp: Date.now()
          })
          return { ok: false, error: gate.reason }
        }
        // A command the user typed in the panel *is* the approval.
        const result = await this.runCommand(request)
        return { ok: result.ok, result }
      }

      case "zes:panel:approve": {
        const request = this.pendingApprovals.get(message.commandId)
        this.pendingApprovals.delete(message.commandId)
        if (!request) return { ok: false, error: "Approval expired" }

        if (!message.approved) {
          this.completeCommand({
            commandId: message.commandId,
            command: request.command,
            ok: false,
            error: "Rejected by user",
            durationMs: 0,
            timestamp: Date.now()
          })
          return { ok: true }
        }

        const result = await this.runCommand(request)
        return { ok: result.ok }
      }

      case "zes:panel:analyze": {
        const event = this.store.get(message.eventId)
        if (!event) return { ok: false, error: "Event not found" }
        if (!this.socket.isOpen) {
          return { ok: false, error: "Agent is not connected" }
        }
        this.socket.send({ type: "analysis.request", event })
        return { ok: true }
      }

      case "zes:panel:export": {
        return { events: this.store.list(message.tabId) }
      }
    }
  }

  /* --------------------------------------------------------------- helpers */

  private snapshot(tabId?: number): AgentSnapshot {
    return {
      status: this.settings.enabled ? this.socket.status : "disabled",
      statusDetail: this.statusDetail,
      settings: this.settings,
      events: this.store.list(tabId),
      stats: this.store.stats(tabId),
      pendingApprovals: [...this.pendingApprovals.values()],
      commandLog: this.commandLog,
      connectedAt: this.socket.connectedAt,
      serverInfo: this.socket.serverInfo
    }
  }

  private broadcast(message: BackgroundToPanelMessage) {
    for (const port of this.ports) {
      try {
        port.postMessage(message)
      } catch {
        this.ports.delete(port)
      }
    }
  }
}

let bridge: AgentBridge | null = null

/**
 * The agent needs MV3-only APIs: `chrome.scripting` for automation commands,
 * and MAIN-world content scripts for the capture hook. Firefox MV2 has
 * neither, so we no-op there rather than start a bridge that can only fail.
 */
export const isAgentSupported = () =>
  typeof chrome !== "undefined" &&
  !!chrome.runtime?.onConnect &&
  !!chrome.scripting?.executeScript

export const initAgentBridge = () => {
  if (!isAgentSupported()) {
    console.info(
      "[ZES] agent bridge unavailable on this browser (requires MV3 scripting) — skipping"
    )
    return null
  }
  if (!bridge) {
    bridge = new AgentBridge()
    bridge.start().catch((e) => console.error("[ZES] bridge failed to start", e))
  }
  return bridge
}
