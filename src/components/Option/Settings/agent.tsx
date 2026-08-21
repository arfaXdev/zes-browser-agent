import React from "react"
import { ExternalLink, Loader2, ShieldCheck, TerminalSquare } from "lucide-react"
import {
  GlassBadge,
  GlassCard,
  GlassSectionTitle,
  Bullet
} from "@/components/Frost"
import { SettingsPanel } from "@/components/ZesAgent/SettingsPanel"
import {
  getAgentSettings,
  setAgentSettings,
  watchAgentSettings
} from "@/libs/zes-agent/settings"
import { DEFAULT_AGENT_SETTINGS, type AgentSettings } from "@/libs/zes-agent/types"

const CodeLine: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <code className="block rounded-md bg-gray-900/90 px-3 py-2 font-mono text-[11px] leading-relaxed text-gray-100 dark:bg-black/40">
    {children}
  </code>
)

/**
 * Options-page view of the agent settings.
 *
 * Shares the exact component the DevTools panel uses, so the two can never
 * drift. Both read and write the same `chrome.storage.local` key, and the
 * storage watcher keeps this page live if you change something in the panel.
 */
export const AgentApp = () => {
  const [settings, setSettings] = React.useState<AgentSettings | null>(null)

  React.useEffect(() => {
    let active = true
    getAgentSettings().then((loaded) => {
      if (active) setSettings(loaded)
    })

    const unwatch = watchAgentSettings((next) => {
      if (active) setSettings(next)
    })

    return () => {
      active = false
      unwatch?.()
    }
  }, [])

  const handleChange = React.useCallback((patch: Partial<AgentSettings>) => {
    // Optimistic: the storage watcher will reconcile if a write is rejected.
    setSettings((current) => (current ? { ...current, ...patch } : current))
    void setAgentSettings(patch)
  }, [])

  if (!settings) {
    return (
      <div className="flex items-center gap-2 py-10 text-sm text-gray-500">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading agent settings…
      </div>
    )
  }

  const unsupported = typeof chrome === "undefined" || !chrome.scripting

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">
          ZES Browser Agent
        </h2>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Streams console errors, uncaught exceptions and failed requests from
          the page to a local agent server, which can diagnose them with an LLM
          and drive the browser back. Everything stays on your machine unless
          you configure a hosted model.
        </p>
      </div>

      {unsupported ? (
        <GlassCard glow="amber" className="p-4">
          <p className="text-xs text-gray-700 dark:text-gray-300">
            This browser doesn't expose the MV3 scripting API, so the agent is
            unavailable here. Use the Chrome build.
          </p>
        </GlassCard>
      ) : null}

      <GlassCard className="p-4">
        <GlassSectionTitle
          variant="blue"
          right={
            <GlassBadge variant={settings.enabled ? "green" : "orange"}>
              {settings.enabled ? "Enabled" : "Disabled"}
            </GlassBadge>
          }>
          <span className="inline-flex items-center gap-2">
            <TerminalSquare className="h-3.5 w-3.5" />
            Getting started
          </span>
        </GlassSectionTitle>

        <ol className="mt-3 space-y-3 text-xs text-gray-600 dark:text-gray-400">
          <li className="flex gap-2">
            <Bullet variant="blue" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <span>Start the agent server from the repo:</span>
              <CodeLine>cd agent-server &amp;&amp; npm install &amp;&amp; npm start</CodeLine>
            </div>
          </li>
          <li className="flex gap-2">
            <Bullet variant="blue" />
            <div className="min-w-0 flex-1">
              Copy the token it prints into the <strong>Token</strong> field
              below, then turn the agent on.
            </div>
          </li>
          <li className="flex gap-2">
            <Bullet variant="blue" />
            <div className="min-w-0 flex-1">
              Open DevTools on any page and pick the{" "}
              <strong>ZES Agent</strong> panel. You'll be asked to grant consent
              once per browser profile.
            </div>
          </li>
        </ol>

        <div className="mt-4 flex items-start gap-2 rounded-lg border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-white/5">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
          <p className="text-[11px] leading-relaxed text-gray-600 dark:text-gray-400">
            The agent captures nothing until you enable it and grant consent.
            Commands that change the page are gated behind an approval prompt by
            default, and secrets are redacted before anything leaves the
            browser.
          </p>
        </div>
      </GlassCard>

      <SettingsPanel settings={settings} onChange={handleChange} />

      <p className="flex items-center gap-1.5 text-[11px] text-gray-400 dark:text-gray-500">
        <ExternalLink className="h-3 w-3" />
        Full server documentation lives in{" "}
        <code className="font-mono">agent-server/README.md</code>.
      </p>
    </div>
  )
}

export default AgentApp

export { DEFAULT_AGENT_SETTINGS }
