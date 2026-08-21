import { randomUUID, timingSafeEqual } from "node:crypto"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import { EventEmitter } from "node:events"
import { WebSocketServer, type WebSocket } from "ws"
import type { ServerConfig } from "./config.js"
import { createProvider, type LlmProvider } from "./providers/index.js"
import {
  envelope,
  parseClientMessage,
  type AgentCommandRequest,
  type AgentCommandResult,
  type AgentEvent,
  type ExtensionToServerMessage,
  type ServerToExtensionMessage
} from "./protocol.js"
import { RateLimiter } from "./rate-limit.js"
import { EventStore } from "./store.js"

const HEARTBEAT_MS = 25_000
const MAX_MESSAGE_BYTES = 2 * 1024 * 1024

interface Session {
  id: string
  socket: WebSocket
  extensionId: string
  authenticated: boolean
  capabilities: string[]
  connectedAt: number
  limiter: RateLimiter
  alive: boolean
}

/** Constant-time token comparison so auth can't be probed by timing. */
const tokenMatches = (expected: string, received: string) => {
  if (!expected) return true
  const a = Buffer.from(expected)
  const b = Buffer.from(received ?? "")
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

export class AgentServer extends EventEmitter {
  readonly store: EventStore
  readonly provider: LlmProvider
  private http: Server
  private wss: WebSocketServer
  private sessions = new Map<string, Session>()
  private pendingCommands = new Map<
    string,
    { resolve: (result: AgentCommandResult) => void; timer: NodeJS.Timeout }
  >()
  private analysisLimiter: RateLimiter
  private heartbeat: NodeJS.Timeout | null = null
  private startedAt = Date.now()

  constructor(private config: ServerConfig) {
    super()
    this.store = new EventStore(config.bufferSize)
    this.provider = createProvider(config)
    this.analysisLimiter = new RateLimiter(config.analysisRateLimit)

    this.http = createServer((req, res) => this.handleHttp(req, res))
    this.wss = new WebSocketServer({
      server: this.http,
      maxPayload: MAX_MESSAGE_BYTES
    })
    this.wss.on("connection", (socket, req) => this.handleConnection(socket, req))
  }

  /* ------------------------------------------------------------- lifecycle */

  listen(): Promise<{ host: string; port: number }> {
    return new Promise((resolve, reject) => {
      this.http.once("error", reject)
      this.http.listen(this.config.port, this.config.host, () => {
        this.http.removeListener("error", reject)
        this.startedAt = Date.now()
        this.startHeartbeat()
        const address = this.http.address()
        resolve({
          host: this.config.host,
          port: typeof address === "object" && address ? address.port : this.config.port
        })
      })
    })
  }

  async close() {
    if (this.heartbeat) clearInterval(this.heartbeat)
    this.heartbeat = null
    for (const { timer } of this.pendingCommands.values()) clearTimeout(timer)
    this.pendingCommands.clear()
    for (const session of this.sessions.values()) {
      try {
        session.socket.close(1001, "Server shutting down")
      } catch {
        /* already gone */
      }
    }
    this.sessions.clear()
    await new Promise<void>((resolve) => this.wss.close(() => resolve()))
    await new Promise<void>((resolve) => this.http.close(() => resolve()))
  }

  get port() {
    const address = this.http.address()
    return typeof address === "object" && address ? address.port : this.config.port
  }

  private startHeartbeat() {
    this.heartbeat = setInterval(() => {
      for (const session of this.sessions.values()) {
        if (!session.alive) {
          session.socket.terminate()
          this.sessions.delete(session.id)
          continue
        }
        session.alive = false
        this.send(session, envelope({ type: "ping" }))
      }
    }, HEARTBEAT_MS)
    this.heartbeat.unref?.()
  }

  private log(...args: unknown[]) {
    if (this.config.verbose) console.log("[zes]", ...args)
  }

  /* ------------------------------------------------------------- websocket */

  private handleConnection(socket: WebSocket, req: IncomingMessage) {
    // Reject anything that isn't loopback, belt-and-braces alongside the bind.
    const remote = req.socket.remoteAddress ?? ""
    if (!/^(::1|::ffff:127\.|127\.)/.test(remote)) {
      socket.close(4003, "Only loopback connections are accepted")
      return
    }

    const session: Session = {
      id: randomUUID(),
      socket,
      extensionId: "",
      authenticated: !this.config.token,
      capabilities: [],
      connectedAt: Date.now(),
      limiter: new RateLimiter(this.config.messageRateLimit),
      alive: true
    }
    this.sessions.set(session.id, session)
    this.log("connection", session.id, "from", remote)

    // A client that never registers is a client we don't want.
    const registerTimeout = setTimeout(() => {
      if (!session.extensionId) socket.close(4001, "Registration timeout")
    }, 10_000)

    socket.on("message", (data) => {
      if (!session.limiter.tryConsume()) {
        this.send(
          session,
          envelope({
            type: "error",
            code: "rate_limited",
            message: "Too many messages — slow down"
          })
        )
        return
      }

      let parsed: unknown
      try {
        parsed = JSON.parse(String(data))
      } catch {
        this.send(
          session,
          envelope({ type: "error", code: "bad_json", message: "Malformed JSON" })
        )
        return
      }

      const message = parseClientMessage(parsed)
      if (!message) {
        this.send(
          session,
          envelope({
            type: "error",
            code: "bad_message",
            message: "Unrecognised message shape"
          })
        )
        return
      }

      if (message.type === "register") clearTimeout(registerTimeout)
      this.handleMessage(session, message).catch((error) => {
        this.log("handler error", error)
        this.send(
          session,
          envelope({
            type: "error",
            code: "internal",
            message: error instanceof Error ? error.message : String(error)
          })
        )
      })
    })

    socket.on("pong", () => {
      session.alive = true
    })

    socket.on("close", () => {
      clearTimeout(registerTimeout)
      this.sessions.delete(session.id)
      this.emit("disconnect", session.id)
      this.log("closed", session.id)
    })

    socket.on("error", (error) => {
      this.log("socket error", session.id, error)
    })
  }

  private async handleMessage(
    session: Session,
    message: ExtensionToServerMessage
  ) {
    session.alive = true

    switch (message.type) {
      case "register": {
        if (!tokenMatches(this.config.token, message.token ?? "")) {
          this.send(
            session,
            envelope({
              type: "error",
              code: "unauthorized",
              message: "Invalid or missing token"
            })
          )
          session.socket.close(4401, "Unauthorized")
          this.sessions.delete(session.id)
          return
        }

        session.authenticated = true
        session.extensionId = message.extensionId
        session.capabilities = message.capabilities ?? []

        this.send(
          session,
          envelope({
            type: "registered",
            sessionId: session.id,
            server: `zes-agent-server/1.0.0 (${this.provider.name}${
              this.provider.model ? `:${this.provider.model}` : ""
            })`
          })
        )
        this.emit("register", session.id, message.extensionId)
        this.log("registered", session.id, message.extensionId)
        return
      }

      case "events": {
        if (!this.requireAuth(session)) return
        const events = message.events as AgentEvent[]
        this.store.add(events)
        this.emit("events", events)

        if (this.config.autoAnalyze) {
          const critical = events.find((e) => e.severity === "critical")
          if (critical) void this.analyze(session, critical)
        }
        return
      }

      case "analysis.request": {
        if (!this.requireAuth(session)) return
        const event = message.event as AgentEvent
        this.store.add([event])
        await this.analyze(session, event)
        return
      }

      case "command.result": {
        if (!this.requireAuth(session)) return
        const result = message.result as AgentCommandResult
        this.store.addResult(result)
        this.emit("command.result", result)

        const pending = result.commandId
          ? this.pendingCommands.get(result.commandId)
          : undefined
        if (pending && result.commandId) {
          clearTimeout(pending.timer)
          this.pendingCommands.delete(result.commandId)
          pending.resolve(result)
        }
        return
      }

      case "pong":
        return
    }
  }

  private requireAuth(session: Session) {
    if (session.authenticated) return true
    this.send(
      session,
      envelope({
        type: "error",
        code: "unauthorized",
        message: "Register before sending data"
      })
    )
    return false
  }

  private send(session: Session, message: ServerToExtensionMessage) {
    if (session.socket.readyState !== session.socket.OPEN) return false
    try {
      session.socket.send(JSON.stringify(message))
      return true
    } catch {
      return false
    }
  }

  /* -------------------------------------------------------------- analysis */

  private async analyze(session: Session | null, event: AgentEvent) {
    if (!this.analysisLimiter.tryConsume()) {
      if (session) {
        this.send(
          session,
          envelope({
            type: "error",
            code: "analysis_rate_limited",
            message: `Analysis rate limit reached (${this.config.analysisRateLimit}/min)`
          })
        )
      }
      return null
    }

    try {
      const analysis = await this.provider.analyze({
        event,
        related: this.store.related(event)
      })
      this.store.setAnalysis(analysis)
      this.broadcast(envelope({ type: "analysis", analysis }))
      this.emit("analysis", analysis)
      return analysis
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.log("analysis failed", message)
      if (session) {
        this.send(
          session,
          envelope({ type: "error", code: "analysis_failed", message })
        )
      }
      return null
    }
  }

  /* -------------------------------------------------------------- commands */

  /** Push a command to every connected extension and await the first result. */
  dispatchCommand(
    request: AgentCommandRequest,
    timeoutMs = 30_000
  ): Promise<AgentCommandResult> {
    const commandId = request.commandId ?? randomUUID()
    const full: AgentCommandRequest = { ...request, commandId }

    const targets = [...this.sessions.values()].filter((s) => s.authenticated)
    if (!targets.length) {
      return Promise.reject(new Error("No extension is connected"))
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingCommands.delete(commandId)
        reject(
          new Error(
            `Command "${request.command}" timed out after ${timeoutMs}ms — the user may not have approved it`
          )
        )
      }, timeoutMs)
      timer.unref?.()

      this.pendingCommands.set(commandId, { resolve, timer })
      for (const session of targets) {
        this.send(session, envelope({ type: "command", request: full }))
      }
    })
  }

  broadcast(message: ServerToExtensionMessage) {
    let sent = 0
    for (const session of this.sessions.values()) {
      if (session.authenticated && this.send(session, message)) sent++
    }
    return sent
  }

  get clients() {
    return [...this.sessions.values()]
      .filter((s) => s.authenticated)
      .map((s) => ({
        sessionId: s.id,
        extensionId: s.extensionId,
        connectedAt: s.connectedAt,
        capabilities: s.capabilities
      }))
  }

  /* ------------------------------------------------------------------ http */

  private json(res: ServerResponse, status: number, body: unknown) {
    const payload = JSON.stringify(body, null, 2)
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "content-length": Buffer.byteLength(payload),
      // The control API is loopback-only; no browser page should reach it.
      "access-control-allow-origin": "null",
      "x-content-type-options": "nosniff"
    })
    res.end(payload)
  }

  private httpAuthorised(req: IncomingMessage) {
    if (!this.config.token) return true
    const header = req.headers.authorization ?? ""
    const bearer = header.startsWith("Bearer ") ? header.slice(7) : ""
    const url = new URL(req.url ?? "/", "http://localhost")
    const queryToken = url.searchParams.get("token") ?? ""
    return (
      tokenMatches(this.config.token, bearer) ||
      tokenMatches(this.config.token, queryToken)
    )
  }

  private readBody(req: IncomingMessage): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = []
      let size = 0
      req.on("data", (chunk: Buffer) => {
        size += chunk.length
        if (size > MAX_MESSAGE_BYTES) {
          reject(new Error("Request body too large"))
          req.destroy()
          return
        }
        chunks.push(chunk)
      })
      req.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8")
        if (!raw) return resolve({})
        try {
          resolve(JSON.parse(raw))
        } catch {
          reject(new Error("Malformed JSON body"))
        }
      })
      req.on("error", reject)
    })
  }

  private async handleHttp(req: IncomingMessage, res: ServerResponse) {
    const remote = req.socket.remoteAddress ?? ""
    if (!/^(::1|::ffff:127\.|127\.)/.test(remote)) {
      this.json(res, 403, { error: "Loopback connections only" })
      return
    }

    const url = new URL(req.url ?? "/", "http://localhost")
    const path = url.pathname.replace(/\/$/, "") || "/"

    if (req.method === "OPTIONS") {
      res.writeHead(204, { allow: "GET,POST,DELETE,OPTIONS" })
      res.end()
      return
    }

    // Health is unauthenticated so tooling can probe liveness cheaply.
    if (path === "/health" || path === "/") {
      this.json(res, 200, {
        ok: true,
        name: "zes-agent-server",
        version: "1.0.0",
        uptimeMs: Date.now() - this.startedAt,
        clients: this.sessions.size,
        provider: this.provider.name,
        model: this.provider.model,
        authRequired: Boolean(this.config.token)
      })
      return
    }

    if (!this.httpAuthorised(req)) {
      this.json(res, 401, { error: "Unauthorized — supply the agent token" })
      return
    }

    try {
      switch (`${req.method} ${path}`) {
        case "GET /events": {
          const tabId = url.searchParams.get("tabId")
          this.json(res, 200, {
            events: this.store.list({
              tabId: tabId ? Number(tabId) : undefined,
              severity: url.searchParams.get("severity") ?? undefined,
              limit: Number(url.searchParams.get("limit")) || 100
            }),
            stats: this.store.stats()
          })
          return
        }

        case "GET /stats": {
          this.json(res, 200, {
            ...this.store.stats(),
            clients: this.clients,
            provider: this.provider.name,
            model: this.provider.model
          })
          return
        }

        case "GET /clients": {
          this.json(res, 200, { clients: this.clients })
          return
        }

        case "GET /results": {
          this.json(res, 200, { results: this.store.listResults() })
          return
        }

        case "DELETE /events": {
          this.store.clear()
          this.json(res, 200, { ok: true })
          return
        }

        case "POST /analyze": {
          const body = (await this.readBody(req)) as { eventId?: string }
          const event = body.eventId ? this.store.get(body.eventId) : undefined
          if (!event) {
            this.json(res, 404, { error: "Event not found" })
            return
          }
          const analysis = await this.analyze(null, event)
          if (!analysis) {
            this.json(res, 429, { error: "Analysis unavailable or rate limited" })
            return
          }
          this.json(res, 200, { analysis })
          return
        }

        case "POST /command": {
          const body = (await this.readBody(req)) as AgentCommandRequest & {
            timeoutMs?: number
          }
          if (!body?.command) {
            this.json(res, 400, { error: "Missing 'command'" })
            return
          }
          const result = await this.dispatchCommand(body, body.timeoutMs ?? 30_000)
          this.json(res, result.ok ? 200 : 422, { result })
          return
        }

        default:
          this.json(res, 404, { error: `No route for ${req.method} ${path}` })
      }
    } catch (error) {
      this.json(res, 500, {
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }
}
