import type { ServerConfig } from "../config.js"
import { AnthropicProvider } from "./anthropic.js"
import { HeuristicProvider } from "./heuristic.js"
import { OllamaProvider } from "./ollama.js"
import { OpenAiProvider } from "./openai.js"
import type { LlmProvider } from "./types.js"

export * from "./types.js"
export { AnthropicProvider, HeuristicProvider, OllamaProvider, OpenAiProvider }

/**
 * Builds the configured provider, falling back to the rule-based one when
 * credentials are missing so the server is always useful out of the box.
 */
export const createProvider = (config: ServerConfig): LlmProvider => {
  const heuristic = new HeuristicProvider()

  switch (config.provider) {
    case "anthropic": {
      const p = new AnthropicProvider(config.model, config.apiKey, config.baseUrl)
      return p.ready ? p : heuristic
    }
    case "openai":
    case "codex": {
      const p = new OpenAiProvider(
        config.provider,
        config.model,
        config.apiKey,
        config.baseUrl
      )
      return p.ready ? p : heuristic
    }
    case "ollama":
      return new OllamaProvider(config.model, config.baseUrl)
    default:
      return heuristic
  }
}
