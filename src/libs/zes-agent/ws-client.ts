import { makeId } from "./fingerprint"
import {
  ZES_PROTOCOL_VERSION,
  type ConnectionStatus,
  type ExtensionToServerMessage,
  type ServerToExtensionMessage
} from "./types"

interface AgentSocketHandlers {
  onStatus: (status: ConnectionStatus, detail?: string) => void
  onMessage: (message: ServerToExtensionMessage) => void
}

/**
 * A message as callers supply it — the envelope fields (`v`/`ts`) are added by
 * `send()`. Distributes over the union so each variant keeps its own payload
 * fields instead of collapsing to the common keys.
 */
type OutboundMessage = ExtensionToServerMessage extends infer T
  ? T extends any
    ? Omit<T, "v" | "id" | "ts"> & { id?: string }
    : never
  : never

/**
 * Resilient WebSocket client for the local agent server.
 *
 * - exponential backoff with jitter (capped at 30s)
 * - heartbeat ping/pong so a dead socket is noticed quickly
 * - outbound queue so events captured while offline are not lost
 */
export class AgentSocket {
  private ws: WebSocket | null = null
  private reconnectTimer: any = null
  private heartbeatTimer: any = null
  private attempt = 0
  private manualClose = false
  private queue: ExtensionToServerMessage[] = []
  private maxQueue = 200
  private lastPongAt = 0

  private url = ""
  private token = ""

  public status: ConnectionStatus = "disconnected"
  public connectedAt: number | undefined
  public serverInfo: string | undefined

  constructor(private handlers: AgentSocketHandlers) {}

  get isOpen() {
    return this.ws?.readyState === WebSocket.OPEN
  }

  private setStatus(status: ConnectionStatus, detail?: string) {
    this.status = status
    this.handlers.onStatus(status, detail)
  }

  connect(url: string, token: string) {
    this.url = url
    this.token = token
    this.manualClose = false

    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return
    }

    this.clearReconnect()
    this.setStatus("connecting")

    let socket: WebSocket
    try {
      socket = new WebSocket(url)
    } catch (e: any) {
      this.setStatus("error", e?.message ?? "Invalid agent URL")
      this.scheduleReconnect()
      return
    }

    this.ws = socket

    socket.onopen = () => {
      this.attempt = 0
      this.connectedAt = Date.now()
      this.lastPongAt = Date.now()
      this.setStatus("connected")
      this.sendRaw({
        v: ZES_PROTOCOL_VERSION,
        id: makeId("reg"),
        ts: Date.now(),
        type: "register",
        client: "extension",
        extensionId: (globalThis as any).chrome?.runtime?.id ?? "unknown",
        token: this.token || undefined,
        capabilities: [],
        userAgent:
          typeof navigator !== "undefined" ? navigator.userAgent : undefined
      } as ExtensionToServerMessage)
      this.flushQueue()
      this.startHeartbeat()
    }

    socket.onmessage = (event) => {
      let parsed: ServerToExtensionMessage
      try {
        parsed = JSON.parse(event.data)
      } catch {
        return
      }
      if (parsed.type === "ping") {
        this.lastPongAt = Date.now()
        this.sendRaw({
          v: ZES_PROTOCOL_VERSION,
          id: makeId("pong"),
          ts: Date.now(),
          type: "pong"
        })
        return
      }
      if (parsed.type === "registered") {
        this.serverInfo = parsed.server
      }
      this.lastPongAt = Date.now()
      this.handlers.onMessage(parsed)
    }

    socket.onerror = () => {
      // `onclose` always follows; keep the detail generic (the Event carries none).
      if (this.status !== "connected") {
        this.setStatus("error", `Cannot reach agent at ${this.url}`)
      }
    }

    socket.onclose = (event) => {
      this.stopHeartbeat()
      this.ws = null
      this.connectedAt = undefined
      if (this.manualClose) {
        this.setStatus("disconnected", "Disconnected")
        return
      }
      this.setStatus(
        "disconnected",
        event.reason || `Agent offline — retrying (attempt ${this.attempt + 1})`
      )
      this.scheduleReconnect()
    }
  }

  disconnect(reason = "Closed by user") {
    this.manualClose = true
    this.clearReconnect()
    this.stopHeartbeat()
    try {
      this.ws?.close(1000, reason)
    } catch {
      /* noop */
    }
    this.ws = null
    this.connectedAt = undefined
    this.setStatus("disconnected", reason)
  }

  /** Drop everything and forget queued messages (used when disabling). */
  shutdown() {
    this.queue = []
    this.disconnect("Agent disabled")
    this.setStatus("disabled")
  }

  private scheduleReconnect() {
    if (this.manualClose || this.reconnectTimer) return
    const base = Math.min(30_000, 1_000 * Math.pow(2, this.attempt))
    const jitter = Math.random() * 500
    this.attempt = Math.min(this.attempt + 1, 10)
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      if (!this.manualClose && this.url) this.connect(this.url, this.token)
    }, base + jitter)
  }

  private clearReconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }

  private startHeartbeat() {
    this.stopHeartbeat()
    this.heartbeatTimer = setInterval(() => {
      if (!this.isOpen) return
      // No traffic for 90s => assume the socket is a zombie and recycle it.
      if (Date.now() - this.lastPongAt > 90_000) {
        try {
          this.ws?.close(4000, "Heartbeat timeout")
        } catch {
          /* noop */
        }
        return
      }
      this.sendRaw({
        v: ZES_PROTOCOL_VERSION,
        id: makeId("pong"),
        ts: Date.now(),
        type: "pong"
      })
    }, 25_000)
  }

  private stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = null
    }
  }

  private sendRaw(message: ExtensionToServerMessage) {
    try {
      this.ws?.send(JSON.stringify(message))
      return true
    } catch {
      return false
    }
  }

  private flushQueue() {
    if (!this.isOpen) return
    const pending = this.queue
    this.queue = []
    for (const message of pending) {
      if (!this.sendRaw(message)) {
        this.queue.push(message)
      }
    }
  }

  /** Send now, or buffer until the socket reconnects. */
  send(message: OutboundMessage): boolean {
    const envelope = {
      v: ZES_PROTOCOL_VERSION,
      id: message.id ?? makeId("msg"),
      ts: Date.now(),
      ...message
    } as ExtensionToServerMessage

    if (this.isOpen) return this.sendRaw(envelope)

    this.queue.push(envelope)
    if (this.queue.length > this.maxQueue) {
      this.queue.splice(0, this.queue.length - this.maxQueue)
    }
    return false
  }

  get queueSize() {
    return this.queue.length
  }
}
