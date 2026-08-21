import type { AgentAnalysis } from "../protocol.js"
import {
  SYSTEM_PROMPT,
  buildUserPrompt,
  normaliseAnalysis,
  parseAnalysisJson
} from "./prompt.js"
import type { AnalysisRequest, LlmProvider } from "./types.js"

const DEFAULT_BASE = "https://api.openai.com/v1"

/**
 * OpenAI Chat Completions. Also covers "codex" and any OpenAI-compatible
 * gateway (LM Studio, vLLM, OpenRouter, …) via ZES_BASE_URL.
 */
export class OpenAiProvider implements LlmProvider {
  constructor(
    readonly name: string,
    readonly model: string,
    private apiKey: string,
    private baseUrl = DEFAULT_BASE
  ) {}

  get ready() {
    // A local gateway may not need a key, so a custom base URL is enough.
    return Boolean(this.apiKey || this.baseUrl !== DEFAULT_BASE)
  }

  async analyze({ event, related, signal }: AnalysisRequest): Promise<AgentAnalysis> {
    const base = (this.baseUrl || DEFAULT_BASE).replace(/\/$/, "")
    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      signal,
      headers: {
        "content-type": "application/json",
        ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {})
      },
      body: JSON.stringify({
        model: this.model,
        temperature: 0.2,
        max_tokens: 1024,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: buildUserPrompt(event, related) }
        ]
      })
    })

    if (!response.ok) {
      const detail = await response.text().catch(() => "")
      throw new Error(
        `OpenAI ${response.status} ${response.statusText}: ${detail.slice(0, 300)}`
      )
    }

    const data = (await response.json()) as {
      choices?: { message?: { content?: string } }[]
    }
    const text = data.choices?.[0]?.message?.content ?? ""

    return normaliseAnalysis(parseAnalysisJson(text), {
      eventId: event.id,
      provider: this.name,
      model: this.model
    })
  }
}
