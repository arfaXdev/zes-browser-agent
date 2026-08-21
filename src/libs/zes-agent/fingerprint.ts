/**
 * Deterministic event fingerprints, used to collapse repeated occurrences of
 * the same problem into a single grouped row (Phase 8: smart filtering).
 */

const hash = (input: string): string => {
  // FNV-1a 32-bit — small, fast, no deps, stable across contexts.
  let h = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

/** Strip volatile bits (ids, uuids, timestamps, ports) from a message. */
export const normaliseMessage = (message: string): string =>
  (message || "")
    .replace(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
      "<uuid>"
    )
    .replace(/\b\d{10,}\b/g, "<ts>")
    .replace(/\b0x[0-9a-f]+\b/gi, "<hex>")
    .replace(/\b\d+\b/g, "<n>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300)

/** First meaningful frame of a stack, used to disambiguate similar messages. */
export const topFrame = (stack?: string): string => {
  if (!stack) return ""
  const lines = stack.split("\n").slice(1)
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) continue
    if (/zes-agent|chrome-extension:\/\//.test(trimmed)) continue
    return trimmed
      .replace(/:\d+:\d+\)?$/, "")
      .replace(/\?[^\s)]*/g, "")
      .slice(0, 160)
  }
  return ""
}

export const computeFingerprint = (input: {
  type: string
  level: string
  message: string
  stack?: string
  url?: string
  status?: number
}): string => {
  const origin = (() => {
    try {
      return input.url ? new URL(input.url).origin : ""
    } catch {
      return ""
    }
  })()

  return hash(
    [
      input.type,
      input.level,
      origin,
      input.status ?? "",
      normaliseMessage(input.message),
      topFrame(input.stack)
    ].join("|")
  )
}

let counter = 0
export const makeId = (prefix = "e"): string => {
  counter = (counter + 1) % 1_000_000
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10)
  return `${prefix}_${Date.now().toString(36)}_${counter.toString(36)}_${rand}`
}
