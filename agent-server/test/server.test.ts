import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { WebSocket } from "ws"
import { loadConfig } from "../src/config.js"
import { AgentServer } from "../src/server.js"
import { makeEvent } from "./helpers.js"

const TOKEN = "test-token"

let server: AgentServer
let port: number
const sockets: WebSocket[] = []

/** Resolves with the next message matching `type`, or rejects on timeout. */
const nextMessage = (socket: WebSocket, type: string, timeout = 3_000) =>
  new Promise<Record<string, any>>((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off("message", onMessage)
      reject(new Error(`Timed out waiting for "${type}"`))
    }, timeout)

    function onMessage(data: unknown) {
      const message = JSON.parse(String(data))
      if (message.type !== type) return
      clearTimeout(timer)
      socket.off("message", onMessage)
      resolve(message)
    }

    socket.on("message", onMessage)
  })

const open = async () => {
  const socket = new WebSocket(`ws://127.0.0.1:${port}`)
  sockets.push(socket)
  await new Promise<void>((resolve, reject) => {
    socket.once("open", () => resolve())
    socket.once("error", reject)
  })
  return socket
}

const register = async (token = TOKEN, extensionId = "ext-1") => {
  const socket = await open()
  const registered = nextMessage(socket, "registered")
  socket.send(
    JSON.stringify({
      v: 1,
      id: "c1",
      ts: Date.now(),
      type: "register",
      client: "extension",
      extensionId,
      token,
      capabilities: ["click"]
    })
  )
  await registered
  return socket
}

const api = async (path: string, init: RequestInit = {}) => {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${TOKEN}`,
      "content-type": "application/json",
      ...(init.headers ?? {})
    }
  })
  return { status: response.status, body: await response.json() }
}

beforeEach(async () => {
  server = new AgentServer(
    loadConfig({ ZES_AGENT_TOKEN: TOKEN, ZES_PORT: "0" } as NodeJS.ProcessEnv)
  )
  await server.listen()
  port = server.port
})

afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.close()
  await server.close()
})

describe("handshake", () => {
  it("registers a client with the right token", async () => {
    const socket = await open()
    const registered = nextMessage(socket, "registered")
    socket.send(
      JSON.stringify({ type: "register", extensionId: "ext-1", token: TOKEN })
    )

    const message = await registered
    expect(message.sessionId).toBeTruthy()
    expect(message.server).toMatch(/zes-agent-server/)
    expect(server.clients).toHaveLength(1)
  })

  it("rejects a wrong token", async () => {
    const socket = await open()
    const error = nextMessage(socket, "error")
    socket.send(
      JSON.stringify({ type: "register", extensionId: "ext-1", token: "nope" })
    )

    expect((await error).code).toBe("unauthorized")
    expect(server.clients).toHaveLength(0)
  })

  it("refuses data before registration", async () => {
    const socket = await open()
    const error = nextMessage(socket, "error")
    socket.send(JSON.stringify({ type: "events", events: [makeEvent()] }))

    expect((await error).code).toBe("unauthorized")
  })

  it("reports malformed input without dropping the connection", async () => {
    const socket = await register()

    const badJson = nextMessage(socket, "error")
    socket.send("{not json")
    expect((await badJson).code).toBe("bad_json")

    const badShape = nextMessage(socket, "error")
    socket.send(JSON.stringify({ type: "nonsense" }))
    expect((await badShape).code).toBe("bad_message")

    expect(socket.readyState).toBe(WebSocket.OPEN)
  })
})

describe("event ingestion", () => {
  it("stores forwarded events and exposes them over http", async () => {
    const socket = await register()
    socket.send(
      JSON.stringify({
        type: "events",
        events: [makeEvent({ id: "ing-1", message: "kaboom", severity: "critical" })]
      })
    )

    await new Promise((r) => setTimeout(r, 100))

    const { status, body } = await api("/events")
    expect(status).toBe(200)
    expect(body.events.some((e: any) => e.id === "ing-1")).toBe(true)
    expect(body.stats.critical).toBe(1)
  })
})

describe("commands", () => {
  it("round-trips a command to the extension", async () => {
    const socket = await register()

    socket.on("message", (data) => {
      const message = JSON.parse(String(data))
      if (message.type !== "command") return
      socket.send(
        JSON.stringify({
          type: "command.result",
          result: {
            commandId: message.request.commandId,
            command: message.request.command,
            ok: true,
            result: { clicked: true },
            durationMs: 5,
            timestamp: Date.now()
          }
        })
      )
    })

    const { status, body } = await api("/command", {
      method: "POST",
      body: JSON.stringify({ command: "click", params: { selector: "#go" } })
    })

    expect(status).toBe(200)
    expect(body.result.ok).toBe(true)
    expect(body.result.result.clicked).toBe(true)
  })

  it("fails fast when nothing is connected", async () => {
    const { status, body } = await api("/command", {
      method: "POST",
      body: JSON.stringify({ command: "reload" })
    })

    expect(status).toBe(500)
    expect(body.error).toMatch(/no extension/i)
  })

  it("times out when the extension never answers", async () => {
    await register()
    const { status, body } = await api("/command", {
      method: "POST",
      body: JSON.stringify({ command: "click", timeoutMs: 150 })
    })

    expect(status).toBe(500)
    expect(body.error).toMatch(/timed out/i)
  })

  it("validates the command body", async () => {
    const { status } = await api("/command", {
      method: "POST",
      body: JSON.stringify({})
    })
    expect(status).toBe(400)
  })
})

describe("analysis", () => {
  it("analyses a stored event on request", async () => {
    const socket = await register()
    const analysis = nextMessage(socket, "analysis")

    socket.send(
      JSON.stringify({
        type: "analysis.request",
        event: makeEvent({
          id: "an-1",
          message: "Cannot read properties of undefined (reading 'x')"
        })
      })
    )

    const message = await analysis
    expect(message.analysis.eventId).toBe("an-1")
    expect(message.analysis.summary).toBeTruthy()
    expect(message.analysis.provider).toBe("heuristic")
  })

  it("returns 404 for an unknown event id over http", async () => {
    const { status } = await api("/analyze", {
      method: "POST",
      body: JSON.stringify({ eventId: "does-not-exist" })
    })
    expect(status).toBe(404)
  })
})

describe("http api", () => {
  it("serves /health without a token", async () => {
    const response = await fetch(`http://127.0.0.1:${port}/health`)
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.ok).toBe(true)
    expect(body.authRequired).toBe(true)
    expect(body.provider).toBe("heuristic")
  })

  it("guards every other route with the token", async () => {
    const response = await fetch(`http://127.0.0.1:${port}/events`)
    expect(response.status).toBe(401)
  })

  it("accepts the token as a query parameter too", async () => {
    const response = await fetch(
      `http://127.0.0.1:${port}/events?token=${TOKEN}`
    )
    expect(response.status).toBe(200)
  })

  it("clears the buffer", async () => {
    const socket = await register()
    socket.send(JSON.stringify({ type: "events", events: [makeEvent()] }))
    await new Promise((r) => setTimeout(r, 100))

    expect((await api("/events")).body.events.length).toBeGreaterThan(0)
    expect((await api("/events", { method: "DELETE" })).status).toBe(200)
    expect((await api("/events")).body.events).toHaveLength(0)
  })

  it("lists connected clients", async () => {
    await register(TOKEN, "ext-A")
    const { body } = await api("/clients")

    expect(body.clients).toHaveLength(1)
    expect(body.clients[0].extensionId).toBe("ext-A")
  })

  it("404s an unknown route", async () => {
    const { status } = await api("/nope")
    expect(status).toBe(404)
  })
})
