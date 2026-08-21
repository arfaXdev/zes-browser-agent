import React from "react"
import { RotateCcw } from "lucide-react"
import {
  GlassButton,
  GlassCard,
  GlassInput,
  GlassSectionTitle,
  GlassSelect,
  cn
} from "@/components/Frost"
import {
  AGENT_COMMANDS,
  DANGEROUS_COMMANDS,
  DEFAULT_AGENT_SETTINGS,
  type AgentCommandName,
  type AgentSettings,
  type AgentSeverity
} from "@/libs/zes-agent/types"

const Toggle: React.FC<{
  label: string
  hint?: string
  checked: boolean
  onChange: (value: boolean) => void
  danger?: boolean
}> = ({ label, hint, checked, onChange, danger }) => (
  <label className="flex cursor-pointer items-start justify-between gap-3 py-2">
    <span className="min-w-0">
      <span
        className={cn(
          "block text-xs font-medium",
          danger
            ? "text-red-600 dark:text-red-400"
            : "text-gray-800 dark:text-gray-200"
        )}>
        {label}
      </span>
      {hint ? (
        <span className="mt-0.5 block text-[10px] leading-relaxed text-gray-500 dark:text-gray-500">
          {hint}
        </span>
      ) : null}
    </span>
    <span className="relative mt-0.5 shrink-0">
      <input
        type="checkbox"
        className="peer sr-only"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span
        className={cn(
          "block h-5 w-9 rounded-full border transition-colors duration-200",
          checked
            ? danger
              ? "border-red-500/40 bg-red-500/60"
              : "border-blue-500/40 bg-blue-500/60"
            : "border-white/20 bg-black/10 dark:bg-white/10"
        )}
      />
      <span
        className={cn(
          "absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform duration-200",
          checked && "translate-x-4"
        )}
      />
    </span>
  </label>
)

const Row: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({
  label,
  hint,
  children
}) => (
  <div className="py-2">
    <div className="mb-1 text-xs font-medium text-gray-800 dark:text-gray-200">
      {label}
    </div>
    {children}
    {hint ? (
      <p className="mt-1 text-[10px] leading-relaxed text-gray-500 dark:text-gray-500">
        {hint}
      </p>
    ) : null}
  </div>
)

const listToText = (list: string[]) => list.join("\n")
const textToList = (text: string) =>
  text
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean)

export const SettingsPanel: React.FC<{
  settings: AgentSettings
  onChange: (patch: Partial<AgentSettings>) => void
}> = ({ settings, onChange }) => {
  const [allowed, setAllowed] = React.useState(listToText(settings.allowedOrigins))
  const [blocked, setBlocked] = React.useState(listToText(settings.blockedOrigins))

  React.useEffect(() => {
    setAllowed(listToText(settings.allowedOrigins))
  }, [settings.allowedOrigins.join("|")])
  React.useEffect(() => {
    setBlocked(listToText(settings.blockedOrigins))
  }, [settings.blockedOrigins.join("|")])

  const toggleCommand = (command: AgentCommandName) => {
    const has = settings.allowedCommands.includes(command)
    onChange({
      allowedCommands: has
        ? settings.allowedCommands.filter((c) => c !== command)
        : [...settings.allowedCommands, command]
    })
  }

  return (
    <div className="frost-scroll h-full space-y-3 overflow-y-auto p-3">
      <GlassCard glow="indigo" className="p-4">
        <GlassSectionTitle variant="blue">Connection</GlassSectionTitle>
        <Row label="Agent WebSocket URL" hint="Loopback addresses only. Default: ws://127.0.0.1:5051">
          <GlassInput
            value={settings.agentUrl}
            spellCheck={false}
            onChange={(e) => onChange({ agentUrl: e.target.value })}
          />
        </Row>
        <Row
          label="Auth token"
          hint="Must match ZES_AGENT_TOKEN on the agent server. Leave blank if the server runs without auth.">
          <GlassInput
            type="password"
            value={settings.token}
            placeholder="optional shared secret"
            onChange={(e) => onChange({ token: e.target.value })}
          />
        </Row>
        <Toggle
          label="Auto-connect"
          hint="Open the WebSocket as soon as the extension starts."
          checked={settings.autoConnect}
          onChange={(autoConnect) => onChange({ autoConnect })}
        />
      </GlassCard>

      <GlassCard glow="emerald" className="p-4">
        <GlassSectionTitle variant="green">Capture</GlassSectionTitle>
        <Row
          label="Minimum severity"
          hint="Smart filtering — anything below this is never stored or relayed.">
          <GlassSelect
            value={settings.minSeverity}
            onChange={(e) =>
              onChange({ minSeverity: e.target.value as AgentSeverity })
            }>
            <option value="info">Info and above (everything)</option>
            <option value="warning">Warning and above</option>
            <option value="error">Error and above</option>
            <option value="critical">Critical only</option>
          </GlassSelect>
        </Row>
        <Toggle
          label="Capture console.log / info / debug"
          hint="Very noisy on most sites. Off by default."
          checked={settings.captureConsoleLogs}
          onChange={(captureConsoleLogs) => onChange({ captureConsoleLogs })}
        />
        <Toggle
          label="Capture failed network requests"
          hint="HTTP status ≥ 400 plus connection failures."
          checked={settings.captureNetwork}
          onChange={(captureNetwork) => onChange({ captureNetwork })}
        />
        <Toggle
          label="Collapse duplicates"
          hint="Repeats of the same error within 15s bump a counter instead of adding rows."
          checked={settings.dedupe}
          onChange={(dedupe) => onChange({ dedupe })}
        />
        <Row label="Rate limit (events/minute)" hint="0 disables the limit.">
          <GlassInput
            type="number"
            min={0}
            max={5000}
            value={settings.maxEventsPerMinute}
            onChange={(e) =>
              onChange({ maxEventsPerMinute: Number(e.target.value) || 0 })
            }
          />
        </Row>
        <Row label="Buffer size" hint="Events kept in memory (minimum 20).">
          <GlassInput
            type="number"
            min={20}
            max={5000}
            value={settings.bufferSize}
            onChange={(e) => onChange({ bufferSize: Number(e.target.value) || 500 })}
          />
        </Row>
      </GlassCard>

      <GlassCard glow="amber" className="p-4">
        <GlassSectionTitle variant="orange">Scope</GlassSectionTitle>
        <Row
          label="Allowed origins"
          hint="One glob per line, e.g. https://*.example.com/*. Empty means every site.">
          <textarea
            value={allowed}
            spellCheck={false}
            rows={3}
            onChange={(e) => setAllowed(e.target.value)}
            onBlur={() => onChange({ allowedOrigins: textToList(allowed) })}
            className="glass-input w-full rounded-lg px-3 py-1.5 font-mono text-[11px]"
          />
        </Row>
        <Row label="Blocked origins" hint="Always wins over the allow list.">
          <textarea
            value={blocked}
            spellCheck={false}
            rows={3}
            onChange={(e) => setBlocked(e.target.value)}
            onBlur={() => onChange({ blockedOrigins: textToList(blocked) })}
            className="glass-input w-full rounded-lg px-3 py-1.5 font-mono text-[11px]"
          />
        </Row>
      </GlassCard>

      <GlassCard glow="rose" className="p-4">
        <GlassSectionTitle variant="red">Safety</GlassSectionTitle>
        <Toggle
          label="Redact secrets"
          hint="Strips values that look like tokens, keys, passwords and auth headers."
          checked={settings.redactSecrets}
          onChange={(redactSecrets) => onChange({ redactSecrets })}
        />
        <Toggle
          label="Require approval for page actions"
          hint="Clicks, typing, navigation and script evaluation wait for your confirmation."
          checked={settings.requireApproval}
          onChange={(requireApproval) => onChange({ requireApproval })}
        />

        <div className="mt-3">
          <div className="mb-1.5 text-xs font-medium text-gray-800 dark:text-gray-200">
            Allowed commands
          </div>
          <div className="flex flex-wrap gap-1.5">
            {AGENT_COMMANDS.map((command) => {
              const enabled = settings.allowedCommands.includes(command)
              const dangerous = DANGEROUS_COMMANDS.includes(command)
              return (
                <button
                  key={command}
                  type="button"
                  onClick={() => toggleCommand(command)}
                  className={cn(
                    "rounded-full px-2 py-0.5 font-mono text-[10px] transition-all duration-200",
                    enabled
                      ? dangerous
                        ? "glass-frost-red text-red-700 dark:text-red-300"
                        : "glass-frost-green text-emerald-700 dark:text-emerald-300"
                      : "glass-badge text-gray-500 dark:text-gray-500"
                  )}>
                  {command}
                </button>
              )
            })}
          </div>
          <p className="mt-1.5 text-[10px] text-gray-500">
            <span className="text-red-500 dark:text-red-400">evaluate</span> runs
            arbitrary JavaScript in the page — enable only when you trust the agent.
          </p>
        </div>
      </GlassCard>

      <GlassCard className="p-4">
        <GlassSectionTitle variant="blue">Consent</GlassSectionTitle>
        <Toggle
          label="Agent enabled"
          hint="Master switch. Off means nothing is captured, stored or relayed."
          checked={settings.enabled}
          onChange={(enabled) => onChange({ enabled })}
        />
        <Toggle
          label="Consent granted"
          hint="Revoking clears the connection and stops all capture immediately."
          checked={settings.consentGranted}
          danger
          onChange={(consentGranted) => onChange({ consentGranted })}
        />
        <GlassButton
          size="sm"
          icon={RotateCcw}
          className="mt-2"
          onClick={() => onChange({ ...DEFAULT_AGENT_SETTINGS })}>
          Reset to defaults
        </GlassButton>
      </GlassCard>
    </div>
  )
}
