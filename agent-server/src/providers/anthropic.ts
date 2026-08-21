import type { AgentAnalysis } from "../protocol.js"
import {
  SYSTEM_PROMPT,
  buildUserPrompt,
  normaliseAnalysis,
  parseAnalysisJson
} from "./prompt.js"
import type { AnalysisRequest, LlmProvider } from "./types.js"

const DEFAULT_BASE = "https://api.anthropic.com"

/** Claude via the Messages API. */
export class AnthropicProvider implements LlmProvider {
  readonly name = "anthropic"

  constructor(
    readonly model: string,
    private apiKey: string,
    private baseUrl = DEFAULT_BASE
  ) {}

  get ready() {
    return Boolean(this.apiKey)
  }

  async analyze({ event, related, signal }: AnalysisRequest): Promise<AgentAnalysis> {
    const response = await fetch(`${this.baseUrl || DEFAULT_BASE}/v1/messages`, {
      method: "POST",
      signal,
      headers: {
        "content-type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 1024,
        temperature: 0.2,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: buildUserPrompt(event, related) }]
      })
    })

    if (!response.ok) {
      const detail = await response.text().catch(() => "")
      throw new Error(
        `Anthropic ${response.status} ${response.statusText}: ${detail.slice(0, 300)}`
      )
    }

    const data = (await response.json()) as {
      content?: { type: string; text?: string }[]
    }
    const text =
      data.content
        ?.filter((block) => block.type === "text")
        .map((block) => block.text ?? "")
        .join("\n") ?? ""

    return normaliseAnalysis(parseAnalysisJson(text), {
      eventId: event.id,
      provider: this.name,
      model: this.model
    })
  }
}
