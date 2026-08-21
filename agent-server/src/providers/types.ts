import type { AgentAnalysis, AgentEvent } from "../protocol.js"

export interface AnalysisRequest {
  event: AgentEvent
  /** Other recent events, for context. */
  related?: AgentEvent[]
  signal?: AbortSignal
}

export interface LlmProvider {
  readonly name: string
  readonly model: string
  /** False when the provider lacks credentials — the server falls back. */
  readonly ready: boolean
  analyze(request: AnalysisRequest): Promise<AgentAnalysis>
}

/** Shape we ask every model to emit, so parsing stays provider-agnostic. */
export interface RawAnalysis {
  summary: string
  rootCause?: string
  confidence?: number
  suggestions?: { title: string; detail?: string }[]
}
