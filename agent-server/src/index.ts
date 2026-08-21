#!/usr/bin/env node
import { loadConfig } from "./config.js"
import { AgentServer } from "./server.js"

export { AgentServer } from "./server.js"
export { loadConfig, type ServerConfig } from "./config.js"
export { EventStore } from "./store.js"
export { RateLimiter } from "./rate-limit.js"
export * from "./protocol.js"
export * from "./providers/index.js"

const dim = (s: string) => `\u001b[2m${s}\u001b[0m`
const bold = (s: string) => `\u001b[1m${s}\u001b[0m`
const cyan = (s: string) => `\u001b[36m${s}\u001b[0m`
const yellow = (s: string) => `\u001b[33m${s}\u001b[0m`

const HELP = `
${bold("zes-agent")} — local agent server for the ZES Browser Agent extension

${bold("Usage")}
  zes-agent [--port 5051] [--host 127.0.0.1] [--token <secret>] [--verbose]

${bold("Environment")}
  ZES_HOST                 Bind address            (default 127.0.0.1)
  ZES_PORT                 Port                    (default 5051)
  ZES_AGENT_TOKEN          Shared secret; generated when unset
  ZES_DISABLE_AUTH=1       Run without a token (loopback only, dev use)
  ZES_PROVIDER             none | anthropic | openai | codex | ollama
  ZES_MODEL                Model id override
  ZES_API_KEY              Provider key (or ANTHROPIC_API_KEY / OPENAI_API_KEY)
  ZES_BASE_URL             API base override (gateways, Ollama)
  ZES_AUTO_ANALYZE=1       Analyse critical events automatically
  ZES_ANALYSIS_RATE_LIMIT  Analyses per minute     (default 10)
  ZES_MESSAGE_RATE_LIMIT   Messages per minute     (default 600)
  ZES_BUFFER_SIZE          Events kept in memory   (default 1000)
  ZES_VERBOSE=1            Chatty logs

${bold("HTTP control API")} ${dim("(Bearer token)")}
  GET    /health           Liveness + provider info (unauthenticated)
  GET    /events           Recent events  ?tabId= &severity= &limit=
  GET    /stats            Counters + connected clients
  GET    /clients          Connected extensions
  GET    /results          Recent command results
  DELETE /events           Clear the buffer
  POST   /analyze          { "eventId": "..." }
  POST   /command          { "command": "click", "params": { ... } }
`

/** Minimal flag parsing — flags win over env vars. */
const applyArgs = (argv: string[], env: NodeJS.ProcessEnv) => {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    const next = () => argv[++i] ?? ""
    switch (arg) {
      case "-h":
      case "--help":
        console.log(HELP)
        process.exit(0)
        break
      case "-v":
      case "--version":
        console.log("zes-agent-server 1.0.0")
        process.exit(0)
        break
      case "--port":
        env.ZES_PORT = next()
        break
      case "--host":
        env.ZES_HOST = next()
        break
      case "--token":
        env.ZES_AGENT_TOKEN = next()
        break
      case "--no-auth":
        env.ZES_DISABLE_AUTH = "1"
        break
      case "--provider":
        env.ZES_PROVIDER = next()
        break
      case "--model":
        env.ZES_MODEL = next()
        break
      case "--auto-analyze":
        env.ZES_AUTO_ANALYZE = "1"
        break
      case "--verbose":
        env.ZES_VERBOSE = "1"
        break
      default:
        if (arg.startsWith("-")) {
          console.error(`Unknown flag: ${arg}\nRun with --help for usage.`)
          process.exit(1)
        }
    }
  }
}

export const main = async (argv = process.argv.slice(2)) => {
  applyArgs(argv, process.env)
  const config = loadConfig()
  const server = new AgentServer(config)

  try {
    const { host, port } = await server.listen()

    console.log("")
    console.log(bold("  ZES Agent Server"))
    console.log(`  ${dim("websocket")}  ${cyan(`ws://${host}:${port}`)}`)
    console.log(`  ${dim("http api  ")}  ${cyan(`http://${host}:${port}/health`)}`)
    console.log(
      `  ${dim("provider ")}  ${server.provider.name}${
        server.provider.model ? dim(` · ${server.provider.model}`) : ""
      }${server.provider.name === "heuristic" ? yellow("  (no LLM configured)") : ""}`
    )
    if (config.token) {
      console.log(`  ${dim("token    ")}  ${cyan(config.token)}`)
      if (config.tokenGenerated) {
        console.log(
          `  ${dim("           paste this into the extension's Agent settings")}`
        )
        console.log(
          `  ${dim("           set ZES_AGENT_TOKEN to keep it stable across restarts")}`
        )
      }
    } else {
      console.log(`  ${yellow("token      auth disabled — loopback only")}`)
    }
    console.log("")
  } catch (error) {
    const err = error as NodeJS.ErrnoException
    if (err.code === "EADDRINUSE") {
      console.error(
        `\n  Port ${config.port} is already in use. Another agent server may be running.\n  Try: ZES_PORT=5052 npm start\n`
      )
    } else {
      console.error("\n  Failed to start:", err.message, "\n")
    }
    process.exit(1)
  }

  if (config.verbose) {
    server.on("register", (sessionId: string, extensionId: string) =>
      console.log(dim(`  + extension ${extensionId} (${sessionId.slice(0, 8)})`))
    )
    server.on("events", (events: { severity: string; message: string }[]) => {
      for (const e of events) {
        console.log(`  ${dim(e.severity.padEnd(8))} ${e.message.slice(0, 120)}`)
      }
    })
  }

  let closing = false
  const shutdown = async (signal: string) => {
    if (closing) return
    closing = true
    console.log(`\n  ${dim(`${signal} — shutting down`)}`)
    await server.close()
    process.exit(0)
  }
  process.on("SIGINT", () => void shutdown("SIGINT"))
  process.on("SIGTERM", () => void shutdown("SIGTERM"))

  return server
}

// Only auto-start when executed directly, so tests can import the module.
const invokedDirectly =
  process.argv[1] != null &&
  /(?:^|[\\/])(?:index\.(?:ts|js)|zes-agent)$/.test(process.argv[1])

if (invokedDirectly) {
  void main()
}
