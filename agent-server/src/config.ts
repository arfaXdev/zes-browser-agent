import { randomBytes } from "node:crypto"

export type ProviderName = "none" | "anthropic" | "openai" | "codex" | "ollama"

export interface ServerConfig {
  host: string
  port: number
  /** Shared secret the extension must present. Empty string disables auth. */
  token: string
  /** True when the token was generated rather than supplied. */
  tokenGenerated: boolean
  provider: ProviderName
  model: string
  apiKey: string
  /** Base URL override, e.g. a local Ollama or an OpenAI-compatible gateway. */
  baseUrl: string
  /** Analyse incoming critical events without waiting to be asked. */
  autoAnalyze: boolean
  /** Max analyses per minute — protects your API bill. */
  analysisRateLimit: number
  /** Max inbound messages per minute per connection. */
  messageRateLimit: number
  /** How many events to retain in memory. */
  bufferSize: number
  verbose: boolean
}

const num = (value: string | undefined, fallback: number) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback
}

const bool = (value: string | undefined, fallback: boolean) => {
  if (value == null || value === "") return fallback
  return /^(1|true|yes|on)$/i.test(value)
}

const inferProvider = (env: NodeJS.ProcessEnv): ProviderName => {
  const explicit = env.ZES_PROVIDER?.toLowerCase() as ProviderName | undefined
  if (explicit) return explicit
  if (env.ANTHROPIC_API_KEY) return "anthropic"
  if (env.OPENAI_API_KEY) return "openai"
  if (env.OLLAMA_HOST || env.OLLAMA_BASE_URL) return "ollama"
  return "none"
}

const defaultModel = (provider: ProviderName) => {
  switch (provider) {
    case "anthropic":
      return "claude-sonnet-4-20250514"
    case "openai":
    case "codex":
      return "gpt-4o-mini"
    case "ollama":
      return "llama3.1"
    default:
      return ""
  }
}

const apiKeyFor = (provider: ProviderName, env: NodeJS.ProcessEnv) => {
  if (env.ZES_API_KEY) return env.ZES_API_KEY
  switch (provider) {
    case "anthropic":
      return env.ANTHROPIC_API_KEY ?? ""
    case "openai":
    case "codex":
      return env.OPENAI_API_KEY ?? ""
    default:
      return ""
  }
}

export const loadConfig = (env: NodeJS.ProcessEnv = process.env): ServerConfig => {
  const provider = inferProvider(env)

  // Auth is on by default: if the operator didn't set a token we mint one and
  // print it, rather than silently running an open socket.
  const explicitToken = env.ZES_AGENT_TOKEN ?? ""
  const authDisabled = bool(env.ZES_DISABLE_AUTH, false)
  const token = authDisabled
    ? ""
    : explicitToken || randomBytes(16).toString("hex")

  return {
    // Loopback only. Binding elsewhere would expose page content to the LAN.
    host: env.ZES_HOST ?? "127.0.0.1",
    port: num(env.ZES_PORT, 5051),
    token,
    tokenGenerated: !authDisabled && !explicitToken,
    provider,
    model: env.ZES_MODEL ?? defaultModel(provider),
    apiKey: apiKeyFor(provider, env),
    baseUrl:
      env.ZES_BASE_URL ??
      env.OLLAMA_BASE_URL ??
      (env.OLLAMA_HOST ? `http://${env.OLLAMA_HOST}` : ""),
    autoAnalyze: bool(env.ZES_AUTO_ANALYZE, false),
    analysisRateLimit: num(env.ZES_ANALYSIS_RATE_LIMIT, 10),
    messageRateLimit: num(env.ZES_MESSAGE_RATE_LIMIT, 600),
    bufferSize: num(env.ZES_BUFFER_SIZE, 1000),
    verbose: bool(env.ZES_VERBOSE, false)
  }
}
