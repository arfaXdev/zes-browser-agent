import type { AgentEvent } from "../protocol.js"
import type { RawAnalysis } from "./types.js"

export const SYSTEM_PROMPT = `You are a senior web debugging assistant embedded in a browser DevTools extension.
You receive a single runtime error captured from a live page, plus recent related errors.
Diagnose it precisely and concisely for a developer who is already looking at the page.

Rules:
- Be specific. Name the likely file, API, or call site when the evidence supports it.
- Do not invent stack frames, file names, or library versions that are not in the input.
- If the evidence is thin, say so and lower your confidence.
- Suggestions must be concrete actions, not "check your code".

Respond with ONLY a JSON object, no markdown fences, matching:
{
  "summary": "one or two sentences describing what went wrong",
  "rootCause": "the most likely underlying cause",
  "confidence": 0.0 to 1.0,
  "suggestions": [{ "title": "short imperative fix", "detail": "how to apply it" }]
}`

const describeEvent = (event: AgentEvent, prefix = "") => {
  const lines: string[] = []
  lines.push(`${prefix}type: ${event.type} (${event.severity})`)
  lines.push(`${prefix}message: ${event.message}`)
  if (event.count > 1) lines.push(`${prefix}occurrences: ${event.count}`)
  if (event.source.url) lines.push(`${prefix}page: ${event.source.url}`)
  if (event.source.filename) {
    lines.push(
      `${prefix}location: ${event.source.filename}:${event.source.lineno ?? "?"}:${
        event.source.colno ?? "?"
      }`
    )
  }
  if (event.network) {
    lines.push(
      `${prefix}request: ${event.network.method ?? "GET"} -> ${
        event.network.status ?? "no response"
      } ${event.network.statusText ?? ""}`.trimEnd()
    )
  }
  if (event.args?.length) {
    lines.push(`${prefix}console args: ${event.args.slice(0, 5).join(" | ")}`)
  }
  if (event.stack) {
    lines.push(`${prefix}stack:\n${event.stack.split("\n").slice(0, 15).join("\n")}`)
  }
  return lines.join("\n")
}

export const buildUserPrompt = (
  event: AgentEvent,
  related: AgentEvent[] = []
): string => {
  const parts = ["## Error under investigation", describeEvent(event)]

  const others = related.filter((e) => e.id !== event.id).slice(0, 5)
  if (others.length) {
    parts.push("\n## Other recent errors on this page")
    others.forEach((e, i) => {
      parts.push(`\n### ${i + 1}\n${describeEvent(e, "")}`)
    })
  }

  if (event.pageTitle) parts.push(`\n## Page title\n${event.pageTitle}`)
  if (event.userAgent) parts.push(`\n## User agent\n${event.userAgent}`)

  return parts.join("\n")
}

/**
 * Models routinely wrap JSON in prose or fences. Pull the first balanced object
 * out rather than trusting `JSON.parse` on the whole response.
 */
export const parseAnalysisJson = (text: string): RawAnalysis => {
  const cleaned = text
    .replace(/^\s*```(?:json)?/i, "")
    .replace(/```\s*$/, "")
    .trim()

  const attempt = (candidate: string): RawAnalysis | null => {
    try {
      const parsed = JSON.parse(candidate)
      if (parsed && typeof parsed === "object" && typeof parsed.summary === "string") {
        return parsed as RawAnalysis
      }
    } catch {
      /* fall through */
    }
    return null
  }

  const direct = attempt(cleaned)
  if (direct) return direct

  const start = cleaned.indexOf("{")
  if (start !== -1) {
    let depth = 0
    let inString = false
    let escaped = false
    for (let i = start; i < cleaned.length; i++) {
      const ch = cleaned[i]!
      if (escaped) {
        escaped = false
        continue
      }
      if (ch === "\\") {
        escaped = true
        continue
      }
      if (ch === '"') inString = !inString
      if (inString) continue
      if (ch === "{") depth++
      if (ch === "}") {
        depth--
        if (depth === 0) {
          const found = attempt(cleaned.slice(start, i + 1))
          if (found) return found
          break
        }
      }
    }
  }

  // Last resort: treat the whole reply as the summary so the user still sees it.
  return { summary: cleaned.slice(0, 1_000) || "The model returned no usable output." }
}

export const normaliseAnalysis = (
  raw: RawAnalysis,
  meta: { eventId: string; provider: string; model: string }
) => ({
  eventId: meta.eventId,
  summary: String(raw.summary ?? "").slice(0, 2_000),
  rootCause: raw.rootCause ? String(raw.rootCause).slice(0, 2_000) : undefined,
  confidence:
    typeof raw.confidence === "number"
      ? Math.max(0, Math.min(1, raw.confidence))
      : undefined,
  provider: meta.provider,
  model: meta.model,
  suggestions: Array.isArray(raw.suggestions)
    ? raw.suggestions.slice(0, 6).map((s) => ({
        title: String(s?.title ?? "").slice(0, 200),
        detail: s?.detail ? String(s.detail).slice(0, 1_000) : undefined
      }))
    : [],
  createdAt: Date.now()
})
