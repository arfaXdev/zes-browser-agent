import { Storage } from "@plasmohq/storage"

import { DEFAULT_AGENT_SETTINGS, type AgentSettings } from "./types"

const STORAGE_KEY = "zesAgentSettings"

const storage = new Storage({ area: "local" })

export const getAgentSettings = async (): Promise<AgentSettings> => {
  try {
    const stored = await storage.get<Partial<AgentSettings>>(STORAGE_KEY)
    if (!stored) return { ...DEFAULT_AGENT_SETTINGS }
    return { ...DEFAULT_AGENT_SETTINGS, ...stored }
  } catch {
    return { ...DEFAULT_AGENT_SETTINGS }
  }
}

export const setAgentSettings = async (
  patch: Partial<AgentSettings>
): Promise<AgentSettings> => {
  const current = await getAgentSettings()
  const next: AgentSettings = { ...current, ...patch }
  await storage.set(STORAGE_KEY, next)
  return next
}

export const resetAgentSettings = async (): Promise<AgentSettings> => {
  await storage.set(STORAGE_KEY, DEFAULT_AGENT_SETTINGS)
  return { ...DEFAULT_AGENT_SETTINGS }
}

export const watchAgentSettings = (
  cb: (settings: AgentSettings) => void
): (() => void) => {
  const handler = (changes: Record<string, any>, area: string) => {
    if (area !== "local") return
    const change = changes[STORAGE_KEY]
    if (!change) return
    try {
      const raw = change.newValue
      const parsed = typeof raw === "string" ? JSON.parse(raw) : raw
      cb({ ...DEFAULT_AGENT_SETTINGS, ...(parsed || {}) })
    } catch {
      /* ignore malformed */
    }
  }
  try {
    chrome.storage.onChanged.addListener(handler)
    return () => chrome.storage.onChanged.removeListener(handler)
  } catch {
    return () => {}
  }
}

/** Simple glob matcher used for origin allow/block lists. */
export const matchesPattern = (value: string, pattern: string): boolean => {
  if (!pattern) return false
  const escaped = pattern
    .trim()
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".")
  try {
    return new RegExp(`^${escaped}$`, "i").test(value)
  } catch {
    return false
  }
}

export const isUrlCaptureAllowed = (
  url: string | undefined,
  settings: AgentSettings
): boolean => {
  if (!url) return true
  const candidates = [url]
  try {
    candidates.push(new URL(url).origin)
    candidates.push(new URL(url).hostname)
  } catch {
    /* non-URL, fall through */
  }

  const blocked = settings.blockedOrigins.some((p) =>
    candidates.some((c) => matchesPattern(c, p))
  )
  if (blocked) return false

  if (settings.allowedOrigins.length === 0) return true

  return settings.allowedOrigins.some((p) =>
    candidates.some((c) => matchesPattern(c, p))
  )
}
