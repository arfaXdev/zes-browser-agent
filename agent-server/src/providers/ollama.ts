import type { AgentAnalysis } from "../protocol.js"
import {
  SYSTEM_PROMPT,
  buildUserPrompt,
  normaliseAnalysis,
  parseAnalysisJson
} from "./prompt.js"
import type { AnalysisRequest, LlmProvider } from "./types.js"

const DEFAULT_BASE = "http://127.0.0.1:11434"

/** Fully local analysis — nothing leaves the machine. */
export class OllamaProvider implements LlmProvider {
  readonly name = "ollama"

  constructor(
    readonly model: string,
    private baseUrl = DEFAULT_BASE
  ) {}

  get ready() {
    return true
  }

  async analyze({ event, related, signal }: AnalysisRequest): Promise<AgentAnalysis> {
    const base = (this.baseUrl || DEFAULT_BASE).replace(/\/$/, "")
    const response = await fetch(`${base}/api/chat`, {
      method: "POST",
      signal,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: this.model,
        stream: false,
        format: "json",
        options: { temperature: 0.2 },
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: buildUserPrompt(event, related) }
        ]
      })
    })

    if (!response.ok) {
      const detail = await response.text().catch(() => "")
      throw new Error(
        `Ollama ${response.status} ${response.statusText}: ${detail.slice(0, 300)}`
      )
    }

    const data = (await response.json()) as { message?: { content?: string } }

    return normaliseAnalysis(parseAnalysisJson(data.message?.content ?? ""), {
      eventId: event.id,
      provider: this.name,
      model: this.model
    })
  }
}
