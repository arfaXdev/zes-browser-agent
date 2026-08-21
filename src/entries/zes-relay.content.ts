/**
 * ZES Browser Agent — ISOLATED-world relay.
 *
 * The MAIN-world hook (`zes-hook.content.ts`) cannot touch `chrome.*`, so it
 * posts events onto the page's message bus. This script is the only thing that
 * listens there, applies redaction + origin gating, and forwards to the
 * background bridge.
 */
import { redactHeaders, redactText, redactUrl } from "@/libs/zes-agent/redact"
import { getAgentSettings, isUrlCaptureAllowed } from "@/libs/zes-agent/settings"
import { classifySeverity, meetsSeverity } from "@/libs/zes-agent/severity"
import { computeFingerprint, makeId } from "@/libs/zes-agent/fingerprint"
import {
  DEFAULT_AGENT_SETTINGS,
  ZES_BRIDGE_MESSAGE,
  type AgentEvent,
  type AgentSettings
} from "@/libs/zes-agent/types"

const CHANNEL = "__ZES_AGENT__"

export default defineContentScript({
  matches: ["http://*/*", "https://*/*", "file://*/*"],
  runAt: "document_start",
  allFrames: true,
  main() {
    let settings: AgentSettings = { ...DEFAULT_AGENT_SETTINGS }
    let settingsReady = false
    const preflightQueue: any[] = []

    const loadSettings = async () => {
      try {
        settings = await getAgentSettings()
      } catch {
        settings = { ...DEFAULT_AGENT_SETTINGS }
      }
      settingsReady = true
      // Replay anything captured during the async settings read.
      const queued = preflightQueue.splice(0, preflightQueue.length)
      queued.forEach(handlePayload)
    }

    loadSettings()

    try {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "local" && changes.zesAgentSettings) loadSettings()
      })
    } catch {
      /* storage listener unavailable in some frames */
    }

    const shouldCapture = (payload: any): boolean => {
      if (!settings.enabled || !settings.consentGranted) return false
      if (!isUrlCaptureAllowed(payload.url ?? location.href, settings)) return false

      if (payload.type === "console") {
        const isNoise =
          payload.level === "log" ||
          payload.level === "info" ||
          payload.level === "debug"
        if (isNoise && !settings.captureConsoleLogs) return false
      }

      if (payload.type === "networkError" && !settings.captureNetwork) return false

      const severity = classifySeverity({
        type: payload.type,
        level: payload.level,
        message: payload.message,
        status: payload.network?.status
      })

      return meetsSeverity(severity, settings.minSeverity)
    }

    const toEvent = (payload: any): Omit<AgentEvent, "tabId" | "frameId"> => {
      const redact = settings.redactSecrets
      const message = redact ? redactText(payload.message) : payload.message ?? ""
      const pageUrl = redact ? redactUrl(payload.url) : payload.url
      const stack = redact ? redactText(payload.stack) : payload.stack

      const severity = classifySeverity({
        type: payload.type,
        level: payload.level,
        message,
        status: payload.network?.status
      })

      return {
        id: makeId("evt"),
        fingerprint: computeFingerprint({
          type: payload.type,
          level: payload.level,
          message,
          stack,
          url: pageUrl,
          status: payload.network?.status
        }),
        type: payload.type,
        level: payload.level,
        severity,
        message: message.slice(0, 4_000),
        args: Array.isArray(payload.args)
          ? payload.args
              .slice(0, 12)
              .map((a: string) => (redact ? redactText(a) : a))
          : undefined,
        stack: stack ? String(stack).slice(0, 8_000) : undefined,
        source: {
          url: pageUrl,
          filename: redact ? redactUrl(payload.filename) : payload.filename,
          lineno: payload.lineno,
          colno: payload.colno
        },
        pageTitle: payload.title,
        userAgent: navigator.userAgent,
        timestamp: payload.timestamp ?? Date.now(),
        count: 1,
        network: payload.network
          ? {
              method: payload.network.method,
              status: payload.network.status,
              statusText: payload.network.statusText,
              durationMs: payload.network.durationMs,
              initiator: payload.network.initiator,
              requestHeaders: redact
                ? redactHeaders(payload.network.requestHeaders)
                : payload.network.requestHeaders,
              body: payload.network.body
                ? (redact
                    ? redactText(payload.network.body)
                    : payload.network.body
                  ).slice(0, 4_000)
                : undefined
            }
          : undefined
      }
    }

    const handlePayload = (payload: any) => {
      if (!settingsReady) {
        if (preflightQueue.length < 100) preflightQueue.push(payload)
        return
      }
      if (!shouldCapture(payload)) return
      try {
        chrome.runtime.sendMessage({
          type: ZES_BRIDGE_MESSAGE,
          payload: toEvent(payload)
        })
      } catch {
        /* extension context invalidated (reload) — nothing to do */
      }
    }

    window.addEventListener("message", (event) => {
      if (event.source !== window) return
      const data = event.data
      if (!data || data.source !== CHANNEL || !data.payload) return
      handlePayload(data.payload)
    })

    /**
     * Fallback capture for browsers/config where the MAIN-world script did not
     * install (e.g. Firefox MV2 builds). The isolated world still sees window
     * error events, just without the page's own Error object.
     */
    window.addEventListener("error", (event) => {
      if ((window as any).__zesAgentHookInstalled) return
      const target = event.target as any
      if (target && target !== window && target.tagName) return
      handlePayload({
        type: "uncaughtException",
        level: "error",
        message: event.message || "Uncaught error",
        filename: event.filename,
        lineno: event.lineno,
        colno: event.colno,
        stack: event.error?.stack,
        url: location.href,
        title: document.title,
        timestamp: Date.now()
      })
    })
  }
})
