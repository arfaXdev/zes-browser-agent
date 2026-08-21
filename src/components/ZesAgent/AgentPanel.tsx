import React from "react"
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  Bug,
  Download,
  Globe,
  Info,
  Plug,
  PlugZap,
  Search,
  Settings2,
  Terminal,
  Trash2
} from "lucide-react"
import {
  Bullet,
  GlassBadge,
  GlassButton,
  GlassEmpty,
  GlassInput,
  GlassStatCard,
  cn
} from "@/components/Frost"
import { ApprovalQueue } from "./ApprovalQueue"
import { CommandConsole } from "./CommandConsole"
import { ConsentGate } from "./ConsentGate"
import { EventDetail } from "./EventDetail"
import { EventRow } from "./EventRow"
import { SettingsPanel } from "./SettingsPanel"
import { useZesAgent } from "@/hooks/useZesAgent"
import { exportEvents, relativeTime } from "@/libs/zes-agent/format"
import type { AgentEvent, AgentSeverity } from "@/libs/zes-agent/types"

type Tab = "events" | "commands" | "settings"
type Filter = "all" | AgentSeverity | "network"

const statusTone = {
  connected: { label: "Connected", variant: "green" as const },
  connecting: { label: "Connecting", variant: "orange" as const },
  disconnected: { label: "Offline", variant: "blue" as const },
  disabled: { label: "Disabled", variant: "blue" as const },
  error: { label: "Error", variant: "red" as const }
}

export const AgentPanel: React.FC<{ tabId?: number }> = ({ tabId }) => {
  const agent = useZesAgent(tabId)
  const [tab, setTab] = React.useState<Tab>("events")
  const [filter, setFilter] = React.useState<Filter>("all")
  const [query, setQuery] = React.useState("")
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [tick, setTick] = React.useState(0)

  // Keeps the "3m ago" labels honest without re-rendering on every event.
  React.useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 15_000)
    return () => clearInterval(id)
  }, [])

  const { settings, events, stats, status } = agent
  const connected = status === "connected"

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase()
    return events.filter((event) => {
      if (filter === "network" && event.type !== "networkError") return false
      if (filter !== "all" && filter !== "network" && event.severity !== filter)
        return false
      if (!q) return true
      return (
        event.message.toLowerCase().includes(q) ||
        event.source.url?.toLowerCase().includes(q) ||
        event.source.filename?.toLowerCase().includes(q) ||
        event.stack?.toLowerCase().includes(q)
      )
    })
  }, [events, filter, query])

  const selected = React.useMemo(
    () => events.find((e) => e.id === selectedId) ?? null,
    [events, selectedId]
  )

  const download = () => {
    const blob = new Blob([exportEvents(filtered)], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `zes-agent-events-${Date.now()}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1_000)
  }

  if (!agent.ready) {
    return (
      <div className="frost-canvas flex h-screen items-center justify-center">
        <div className="flex items-center gap-2 text-xs text-gray-500">
          <Bullet variant="blue" pulse />
          Connecting to the ZES background service…
        </div>
      </div>
    )
  }

  if (!settings.consentGranted || !settings.enabled) {
    return (
      <div className="frost-canvas h-screen overflow-auto">
        <ConsentGate
          settings={settings}
          onGrant={() =>
            agent.updateSettings({ consentGranted: true, enabled: true })
          }
        />
      </div>
    )
  }

  const tone = statusTone[status] ?? statusTone.disconnected

  return (
    <div className="frost-canvas flex h-screen flex-col overflow-hidden">
      {/* ------------------------------------------------------------ header */}
      <header className="glass-strong z-10 shrink-0 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <div className="glass-frost-blue flex h-7 w-7 items-center justify-center rounded-lg">
            <Bug className="h-4 w-4 text-blue-500 dark:text-blue-400" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xs font-semibold leading-tight text-gray-900 dark:text-gray-100">
              ZES Browser Agent
            </h1>
            <div className="flex items-center gap-1 text-[10px] text-gray-500 dark:text-gray-500">
              <Bullet variant={tone.variant} pulse={status === "connecting"} />
              <span>{tone.label}</span>
              {agent.connectedAt ? (
                <span className="truncate">
                  · up {relativeTime(agent.connectedAt).replace(" ago", "")}
                </span>
              ) : null}
            </div>
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            {connected ? (
              <GlassButton
                size="sm"
                icon={PlugZap}
                onClick={agent.disconnect}
                title="Disconnect from the local agent">
                Disconnect
              </GlassButton>
            ) : (
              <GlassButton
                size="sm"
                variant="primary"
                icon={Plug}
                onClick={agent.connect}
                title={settings.agentUrl}>
                Connect
              </GlassButton>
            )}
            <GlassButton
              size="sm"
              icon={Download}
              onClick={download}
              title="Export the filtered events as JSON"
            />
            <GlassButton
              size="sm"
              variant="destructive"
              icon={Trash2}
              onClick={() => {
                agent.clear(tabId)
                setSelectedId(null)
              }}
              title="Clear captured events"
            />
          </div>
        </div>

        {agent.statusDetail ? (
          <p className="mt-1.5 truncate text-[10px] text-gray-500 dark:text-gray-500">
            {agent.statusDetail}
          </p>
        ) : null}

        {/* tabs */}
        <nav className="mt-2.5 flex gap-1">
          {(
            [
              ["events", "Events", Activity],
              ["commands", "Commands", Terminal],
              ["settings", "Settings", Settings2]
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={cn(
                "flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-all duration-200",
                tab === key
                  ? "glass-frost-blue text-blue-700 dark:text-blue-300"
                  : "text-gray-500 hover:text-gray-800 dark:text-gray-500 dark:hover:text-gray-300"
              )}>
              <Icon className="h-3.5 w-3.5" />
              {label}
              {key === "commands" && agent.pendingApprovals.length ? (
                <span className="ml-0.5 rounded-full bg-orange-500 px-1.5 text-[9px] font-bold text-white">
                  {agent.pendingApprovals.length}
                </span>
              ) : null}
            </button>
          ))}
        </nav>
      </header>

      {/* ------------------------------------------------------------- body */}
      {tab === "settings" ? (
        <SettingsPanel settings={settings} onChange={agent.updateSettings} />
      ) : tab === "commands" ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          {agent.pendingApprovals.length ? (
            <div className="p-3 pb-0">
              <ApprovalQueue
                requests={agent.pendingApprovals}
                onDecide={agent.approve}
              />
            </div>
          ) : null}
          <CommandConsole
            settings={settings}
            commandLog={agent.commandLog}
            tabId={tabId}
            onRun={agent.runCommand}
          />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* stat cards */}
          <div className="grid shrink-0 grid-cols-4 gap-2 p-3 pb-2">
            <GlassStatCard
              label="Critical"
              value={stats.critical}
              icon={AlertOctagon}
              frost="red"
              active={filter === "critical"}
              onClick={() =>
                setFilter((f) => (f === "critical" ? "all" : "critical"))
              }
            />
            <GlassStatCard
              label="Errors"
              value={stats.errors}
              icon={AlertTriangle}
              frost="orange"
              active={filter === "error"}
              onClick={() => setFilter((f) => (f === "error" ? "all" : "error"))}
            />
            <GlassStatCard
              label="Network"
              value={stats.network}
              icon={Globe}
              frost="blue"
              active={filter === "network"}
              onClick={() =>
                setFilter((f) => (f === "network" ? "all" : "network"))
              }
            />
            <GlassStatCard
              label="Relayed"
              value={stats.forwarded}
              icon={Activity}
              frost="green"
              change={stats.dropped ? `${stats.dropped} dropped` : undefined}
            />
          </div>

          {agent.pendingApprovals.length ? (
            <div className="px-3 pb-2">
              <ApprovalQueue
                requests={agent.pendingApprovals}
                onDecide={agent.approve}
              />
            </div>
          ) : null}

          {/* search + filters */}
          <div className="flex shrink-0 items-center gap-2 px-3 pb-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
              <GlassInput
                value={query}
                placeholder="Filter messages, files, URLs…"
                onChange={(e) => setQuery(e.target.value)}
                className="pl-8 text-[11px]"
              />
            </div>
            <div className="flex gap-1">
              {(["all", "critical", "error", "warning", "info"] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[10px] font-medium capitalize transition-all",
                    filter === f
                      ? "glass-frost-blue text-blue-700 dark:text-blue-300"
                      : "glass-badge text-gray-500"
                  )}>
                  {f}
                </button>
              ))}
            </div>
          </div>

          {/* list + detail */}
          <div className="flex min-h-0 flex-1 gap-2 px-3 pb-3">
            <div
              className={cn(
                "frost-scroll min-h-0 space-y-1.5 overflow-y-auto",
                selected ? "w-1/2" : "w-full"
              )}>
              {filtered.length === 0 ? (
                <GlassEmpty
                  icon={events.length ? Search : Info}
                  title={events.length ? "No matching events" : "No events captured"}
                  description={
                    events.length
                      ? "Try clearing the search or switching the severity filter."
                      : `Watching this tab for ${settings.minSeverity} and above. Reload the page to capture errors that fire on load.`
                  }
                  action={
                    events.length ? (
                      <GlassButton
                        size="sm"
                        onClick={() => {
                          setQuery("")
                          setFilter("all")
                        }}>
                        Reset filters
                      </GlassButton>
                    ) : null
                  }
                />
              ) : (
                filtered.map((event: AgentEvent) => (
                  <EventRow
                    key={event.id}
                    event={event}
                    selected={event.id === selectedId}
                    onSelect={(e) =>
                      setSelectedId((id) => (id === e.id ? null : e.id))
                    }
                  />
                ))
              )}
            </div>

            {selected ? (
              <div className="min-h-0 w-1/2">
                <EventDetail
                  event={selected}
                  agentConnected={connected}
                  onClose={() => setSelectedId(null)}
                  onAnalyze={agent.analyze}
                  onRunCommand={agent.runCommand}
                />
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------ footer */}
      <footer className="glass shrink-0 flex items-center gap-2 px-3 py-1.5 text-[10px] text-gray-500 dark:text-gray-500">
        <GlassBadge variant={tone.variant}>{tone.label}</GlassBadge>
        <span className="truncate font-mono">{settings.agentUrl}</span>
        <span className="ml-auto shrink-0 tabular-nums">
          {stats.total} events · {filtered.length} shown
          {tabId != null ? ` · tab #${tabId}` : ""}
        </span>
      </footer>
    </div>
  )
}
