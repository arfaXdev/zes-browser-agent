import { describe, expect, it } from "vitest"
import { loadConfig } from "../src/config.js"
import { createProvider } from "../src/providers/index.js"

const env = (overrides: Record<string, string> = {}) =>
  overrides as NodeJS.ProcessEnv

describe("loadConfig", () => {
  it("defaults to loopback on 5051", () => {
    const config = loadConfig(env())
    expect(config.host).toBe("127.0.0.1")
    expect(config.port).toBe(5051)
  })

  it("mints a token when none is supplied", () => {
    const config = loadConfig(env())
    expect(config.token).toHaveLength(32)
    expect(config.tokenGenerated).toBe(true)
  })

  it("keeps an explicit token", () => {
    const config = loadConfig(env({ ZES_AGENT_TOKEN: "s3cret" }))
    expect(config.token).toBe("s3cret")
    expect(config.tokenGenerated).toBe(false)
  })

  it("can disable auth explicitly", () => {
    const config = loadConfig(env({ ZES_DISABLE_AUTH: "1" }))
    expect(config.token).toBe("")
    expect(config.tokenGenerated).toBe(false)
  })

  it("infers the provider from whichever key is present", () => {
    expect(loadConfig(env()).provider).toBe("none")
    expect(loadConfig(env({ ANTHROPIC_API_KEY: "k" })).provider).toBe("anthropic")
    expect(loadConfig(env({ OPENAI_API_KEY: "k" })).provider).toBe("openai")
    expect(loadConfig(env({ OLLAMA_HOST: "localhost:11434" })).provider).toBe("ollama")
  })

  it("lets ZES_PROVIDER win over inference", () => {
    const config = loadConfig(
      env({ ANTHROPIC_API_KEY: "k", ZES_PROVIDER: "ollama" })
    )
    expect(config.provider).toBe("ollama")
  })

  it("picks a sensible default model per provider", () => {
    expect(loadConfig(env({ ANTHROPIC_API_KEY: "k" })).model).toMatch(/claude/)
    expect(loadConfig(env({ OPENAI_API_KEY: "k" })).model).toMatch(/gpt/)
    expect(loadConfig(env({ ZES_PROVIDER: "ollama" })).model).toMatch(/llama/)
    expect(loadConfig(env({ ZES_MODEL: "custom-1" })).model).toBe("custom-1")
  })

  it("falls back on invalid numeric input", () => {
    const config = loadConfig(env({ ZES_PORT: "not-a-port", ZES_BUFFER_SIZE: "-5" }))
    expect(config.port).toBe(5051)
    expect(config.bufferSize).toBe(1000)
  })

  it("parses booleans loosely", () => {
    expect(loadConfig(env({ ZES_AUTO_ANALYZE: "true" })).autoAnalyze).toBe(true)
    expect(loadConfig(env({ ZES_AUTO_ANALYZE: "yes" })).autoAnalyze).toBe(true)
    expect(loadConfig(env({ ZES_AUTO_ANALYZE: "0" })).autoAnalyze).toBe(false)
    expect(loadConfig(env({ ZES_AUTO_ANALYZE: "" })).autoAnalyze).toBe(false)
  })
})

describe("createProvider", () => {
  it("uses the heuristic provider when nothing is configured", () => {
    expect(createProvider(loadConfig(env())).name).toBe("heuristic")
  })

  it("falls back to heuristics when an LLM provider has no key", () => {
    const config = loadConfig(env({ ZES_PROVIDER: "anthropic" }))
    expect(createProvider(config).name).toBe("heuristic")
  })

  it("builds the requested provider when credentials exist", () => {
    expect(createProvider(loadConfig(env({ ANTHROPIC_API_KEY: "k" }))).name).toBe(
      "anthropic"
    )
    expect(createProvider(loadConfig(env({ OPENAI_API_KEY: "k" }))).name).toBe("openai")
  })

  it("allows ollama without an api key", () => {
    expect(createProvider(loadConfig(env({ ZES_PROVIDER: "ollama" }))).name).toBe(
      "ollama"
    )
  })
})
