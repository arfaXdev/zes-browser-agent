/**
 * DevTools page for the ZES Browser Agent.
 *
 * This page is invisible — it exists only to register the panel and to stream
 * network failures (which only the DevTools protocol can see) into the
 * background bridge.
 */
import { classifySeverity } from "@/libs/zes-agent/severity"
import { computeFingerprint, makeId } from "@/libs/zes-agent/fingerprint"
import { redactHeaders, redactText, redactUrl } from "@/libs/zes-agent/redact"
import { getAgentSettings, isUrlCaptureAllowed } from "@/libs/zes-agent/settings"
import {
  DEFAULT_AGENT_SETTINGS,
  type AgentEvent,
  type AgentSettings
} from "@/libs/zes-agent/types"

chrome.devtools.panels.create(
  "ZES Agent",
  "/icon/48.png",
  "/zes-panel.html",
  () => {
    /* panel created */
  }
)

let settings: AgentSettings = { ...DEFAULT_AGENT_SETTINGS }

const refreshSettings = async () => {
  try {
    settings = await getAgentSettings()
  } catch {
    settings = { ...DEFAULT_AGENT_SETTINGS }
  }
}

refreshSettings()
chrome.storage?.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.zesAgentSettings) refreshSettings()
})

const inspectedTabId = chrome.devtools.inspectedWindow.tabId

const headersToRecord = (
  headers: chrome.devtools.network.Request["request"]["headers"]
): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const header of headers ?? []) {
    if (header?.name) out[header.name] = header.value ?? ""
  }
  return out
}

chrome.devtools.network.onRequestFinished.addListener((request: any) => {
  if (!settings.enabled || !settings.consentGranted || !settings.captureNetwork)
    return

  const status: number = request?.response?.status ?? 0
  // Only failures are interesting; 0 means the request never completed.
  if (status !== 0 && status < 400) return

  const requestUrl: string = request?.request?.url ?? ""
  if (!requestUrl || requestUrl.startsWith("chrome-extension://")) return
  if (!isUrlCaptureAllowed(requestUrl, settings)) return

  const method: string = request?.request?.method ?? "GET"
  const statusText: string = request?.response?.statusText || "Request failed"
  const redact = settings.redactSecrets
  const safeUrl = redact ? redactUrl(requestUrl) : requestUrl
  const message = redactText(
    `${method} ${safeUrl} → ${status || "no response"} ${statusText}`.trim()
  )

  const severity = classifySeverity({
    type: "networkError",
    level: "error",
    message,
    status
  })

  const event: AgentEvent = {
    id: makeId("evt"),
    fingerprint: computeFingerprint({
      type: "networkError",
      level: "error",
      message,
      url: safeUrl,
      status
    }),
    type: "networkError",
    level: "error",
    severity,
    message,
    source: { url: safeUrl },
    tabId: inspectedTabId,
    timestamp: Date.now(),
    count: 1,
    network: {
      method,
      status,
      statusText,
      durationMs: Math.round(request?.time ?? 0),
      initiator: request?._initiator?.type ?? "devtools",
      requestHeaders: redact
        ? redactHeaders(headersToRecord(request?.request?.headers))
        : headersToRecord(request?.request?.headers)
    }
  }

  try {
    chrome.runtime.sendMessage({
      type: "zes:devtools:event",
      tabId: inspectedTabId,
      payload: event
    })
  } catch {
    /* background asleep or extension reloading */
  }
})
