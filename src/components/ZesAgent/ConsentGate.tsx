import React from "react"
import { Eye, Lock, ShieldCheck, Wifi } from "lucide-react"
import { GlassButton, GlassCard, GlassDivider } from "@/components/Frost"
import type { AgentSettings } from "@/libs/zes-agent/types"

const Point: React.FC<{
  icon: React.ElementType
  title: string
  children: React.ReactNode
}> = ({ icon: Icon, title, children }) => (
  <div className="flex gap-3">
    <div className="glass-badge mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg">
      <Icon className="h-3.5 w-3.5 text-blue-500 dark:text-blue-400" />
    </div>
    <div>
      <div className="text-xs font-semibold text-gray-800 dark:text-gray-200">
        {title}
      </div>
      <p className="mt-0.5 text-[11px] leading-relaxed text-gray-600 dark:text-gray-400">
        {children}
      </p>
    </div>
  </div>
)

/**
 * Phase 8 consent gate. Nothing is captured or relayed until the user
 * explicitly opts in — this screen is what they opt in from.
 */
export const ConsentGate: React.FC<{
  settings: AgentSettings
  onGrant: () => void
}> = ({ settings, onGrant }) => (
  <div className="flex h-full items-center justify-center p-6">
    <GlassCard glow="indigo" className="max-w-md">
      <div className="mb-4 flex items-center gap-2.5">
        <div className="glass-frost-blue flex h-10 w-10 items-center justify-center rounded-xl">
          <ShieldCheck className="h-5 w-5 text-blue-500 dark:text-blue-400" />
        </div>
        <div>
          <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
            Enable the ZES Browser Agent
          </h2>
          <p className="text-[11px] text-gray-500 dark:text-gray-400">
            Local-only debugging assistant
          </p>
        </div>
      </div>

      <p className="mb-4 text-[11px] leading-relaxed text-gray-600 dark:text-gray-400">
        The agent watches this tab for errors and can relay them to a helper
        process running on your own machine. Nothing leaves your device unless
        that helper itself calls an external model.
      </p>

      <div className="space-y-3">
        <Point icon={Eye} title="What gets captured">
          Console errors and warnings, uncaught exceptions, unhandled promise
          rejections, CSP violations and failed network requests — filtered to
          <span className="font-semibold"> {settings.minSeverity}</span> and above.
        </Point>
        <Point icon={Wifi} title="Where it goes">
          A WebSocket to <span className="font-mono">{settings.agentUrl}</span>.
          Loopback only; no remote endpoint is contacted by the extension.
        </Point>
        <Point icon={Lock} title="What stays private">
          Values that look like tokens, keys, passwords or auth headers are
          redacted before sending. Page automation requires your approval each
          time.
        </Point>
      </div>

      <GlassDivider />

      <div className="flex items-center justify-between gap-3">
        <p className="text-[10px] text-gray-500 dark:text-gray-500">
          You can revoke this at any time from the Settings tab.
        </p>
        <GlassButton variant="primary" onClick={onGrant} icon={ShieldCheck}>
          Enable agent
        </GlassButton>
      </div>
    </GlassCard>
  </div>
)
