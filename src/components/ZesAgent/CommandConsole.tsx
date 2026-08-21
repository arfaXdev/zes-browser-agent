import React from "react"
import { CheckCircle2, Play, Terminal, XCircle } from "lucide-react"
import {
  GlassBadge,
  GlassButton,
  GlassCard,
  GlassEmpty,
  GlassInput,
  GlassSectionTitle,
  GlassSelect
} from "@/components/Frost"
import { clockTime } from "@/libs/zes-agent/format"
import {
  AGENT_COMMANDS,
  type AgentCommandName,
  type AgentCommandRequest,
  type AgentCommandResult,
  type AgentSettings
} from "@/libs/zes-agent/types"

/** Which parameter fields each command needs, so the form stays honest. */
const COMMAND_FIELDS: Partial<
  Record<AgentCommandName, { key: string; label: string; placeholder?: string }[]>
> = {
  click: [{ key: "selector", label: "Selector", placeholder: "button.submit" }],
  fill: [
    { key: "selector", label: "Selector", placeholder: "input[name=email]" },
    { key: "value", label: "Value", placeholder: "hello@example.com" }
  ],
  setValue: [
    { key: "selector", label: "Selector", placeholder: "#search" },
    { key: "value", label: "Value" }
  ],
  submit: [{ key: "selector", label: "Form selector", placeholder: "form#login" }],
  navigate: [{ key: "url", label: "URL", placeholder: "https://example.com" }],
  scrollTo: [{ key: "selector", label: "Selector (or leave blank)" }],
  waitForSelector: [
    { key: "selector", label: "Selector" },
    { key: "timeout", label: "Timeout (ms)", placeholder: "5000" }
  ],
  querySelectorAll: [
    { key: "selector", label: "Selector", placeholder: "a[href]" },
    { key: "limit", label: "Limit", placeholder: "30" }
  ],
  highlight: [{ key: "selector", label: "Selector" }],
  openTab: [{ key: "url", label: "URL" }],
  activateTab: [{ key: "tabId", label: "Tab id" }],
  log: [{ key: "message", label: "Message" }],
  evaluate: [{ key: "expression", label: "Expression", placeholder: "document.title" }]
}

export const CommandConsole: React.FC<{
  settings: AgentSettings
  commandLog: AgentCommandResult[]
  tabId?: number
  onRun: (request: AgentCommandRequest) => void
}> = ({ settings, commandLog, tabId, onRun }) => {
  const available = AGENT_COMMANDS.filter((c) =>
    settings.allowedCommands.includes(c)
  )
  const [command, setCommand] = React.useState<AgentCommandName>(
    available[0] ?? "getPageContent"
  )
  const [params, setParams] = React.useState<Record<string, string>>({})

  React.useEffect(() => {
    if (!available.includes(command) && available.length) setCommand(available[0])
  }, [available.join("|")])

  const fields = COMMAND_FIELDS[command] ?? []

  const run = () => {
    const parsed: Record<string, any> = {}
    for (const [key, value] of Object.entries(params)) {
      if (value === "") continue
      parsed[key] = /^\d+$/.test(value) ? Number(value) : value
    }
    onRun({ command, params: parsed, tabId })
    setParams({})
  }

  return (
    <div className="frost-scroll h-full space-y-3 overflow-y-auto p-3">
      <GlassCard glow="violet" className="p-4">
        <GlassSectionTitle variant="blue">Run a command</GlassSectionTitle>
        <p className="mb-2 text-[10px] leading-relaxed text-gray-500 dark:text-gray-500">
          Commands you run here execute immediately against
          {tabId != null ? ` tab #${tabId}` : " the active tab"} — the panel click
          counts as your approval.
        </p>

        <div className="space-y-2">
          <GlassSelect
            value={command}
            onChange={(e) => {
              setCommand(e.target.value as AgentCommandName)
              setParams({})
            }}>
            {available.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </GlassSelect>

          {fields.map((field) => (
            <div key={field.key}>
              <label className="mb-0.5 block text-[10px] text-gray-500 dark:text-gray-500">
                {field.label}
              </label>
              <GlassInput
                spellCheck={false}
                placeholder={field.placeholder}
                value={params[field.key] ?? ""}
                onChange={(e) =>
                  setParams((p) => ({ ...p, [field.key]: e.target.value }))
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter") run()
                }}
              />
            </div>
          ))}

          <GlassButton variant="primary" size="sm" icon={Play} onClick={run}>
            Execute
          </GlassButton>
        </div>
      </GlassCard>

      <div>
        <GlassSectionTitle variant="green">History</GlassSectionTitle>
        {commandLog.length === 0 ? (
          <GlassEmpty
            icon={Terminal}
            title="No commands yet"
            description="Results from the panel and from the local agent both land here."
          />
        ) : (
          <div className="space-y-2">
            {commandLog.map((result, i) => (
              <div
                key={`${result.commandId}-${i}`}
                className={
                  result.ok
                    ? "glass-frost-green rounded-lg p-2.5"
                    : "glass-frost-red rounded-lg p-2.5"
                }>
                <div className="flex items-center gap-1.5">
                  {result.ok ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 text-red-500 dark:text-red-400" />
                  )}
                  <span className="font-mono text-[11px] font-semibold text-gray-800 dark:text-gray-200">
                    {result.command}
                  </span>
                  {result.tabId != null ? (
                    <GlassBadge>tab {result.tabId}</GlassBadge>
                  ) : null}
                  <span className="ml-auto font-mono text-[10px] tabular-nums text-gray-500">
                    {result.durationMs}ms · {clockTime(result.timestamp)}
                  </span>
                </div>
                {result.error ? (
                  <p className="mt-1 break-words font-mono text-[10px] text-red-600 dark:text-red-400">
                    {result.error}
                  </p>
                ) : result.result !== undefined ? (
                  <pre className="frost-scroll mt-1 max-h-32 overflow-auto font-mono text-[10px] leading-relaxed text-gray-700 dark:text-gray-300">
                    {typeof result.result === "string"
                      ? result.result.slice(0, 2_000)
                      : JSON.stringify(result.result, null, 2)?.slice(0, 2_000)}
                  </pre>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
