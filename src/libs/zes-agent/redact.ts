/**
 * Best-effort secret redaction applied before anything leaves the browser.
 * Phase 6 (security): the local agent may forward payloads to an LLM, so we
 * scrub the obvious credential shapes first.
 */

const PATTERNS: Array<[RegExp, string]> = [
  // Bearer / auth headers
  [/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{12,}/gi, "$1 <redacted>"],
  // JWTs
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "<jwt>"],
  // Common vendor key prefixes
  [/\b(sk|pk|rk|ak)-[A-Za-z0-9_-]{16,}\b/g, "<api-key>"],
  [/\bgh[pousr]_[A-Za-z0-9]{16,}\b/g, "<github-token>"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "<aws-key>"],
  [/\bAIza[0-9A-Za-z_-]{20,}\b/g, "<google-key>"],
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}\b/g, "<slack-token>"],
  // key=value pairs in query strings / JSON
  [
    /(["']?(?:password|passwd|pwd|secret|token|api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|authorization|auth|session|cookie|credential)["']?\s*[:=]\s*)(["']?)([^"'&\s,}]{4,})\2/gi,
    "$1$2<redacted>$2"
  ],
  // Credit-card-ish digit runs
  [/\b(?:\d[ -]*?){13,16}\b/g, "<card>"],
  // Emails (partially masked, still useful for debugging)
  [
    /\b([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*(@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g,
    "$1***$2"
  ]
]

export const redactText = (input: string | undefined): string => {
  if (!input) return input ?? ""
  let out = input
  for (const [pattern, replacement] of PATTERNS) {
    out = out.replace(pattern, replacement)
  }
  return out
}

export const redactUrl = (url: string | undefined): string => {
  if (!url) return url ?? ""
  try {
    const parsed = new URL(url)
    const sensitive = [
      "token",
      "access_token",
      "id_token",
      "refresh_token",
      "api_key",
      "apikey",
      "key",
      "secret",
      "password",
      "code",
      "signature",
      "sig"
    ]
    let touched = false
    parsed.searchParams.forEach((_, k) => {
      if (sensitive.includes(k.toLowerCase())) {
        parsed.searchParams.set(k, "<redacted>")
        touched = true
      }
    })
    if (parsed.username || parsed.password) {
      parsed.username = ""
      parsed.password = ""
      touched = true
    }
    return touched ? parsed.toString() : url
  } catch {
    return redactText(url)
  }
}

const SENSITIVE_HEADERS = new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "x-auth-token",
  "proxy-authorization"
])

export const redactHeaders = (
  headers: Record<string, string> | undefined
): Record<string, string> | undefined => {
  if (!headers) return headers
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(headers)) {
    out[k] = SENSITIVE_HEADERS.has(k.toLowerCase()) ? "<redacted>" : redactText(v)
  }
  return out
}
