import React from "react"
import {
  AlertOctagon,
  AlertTriangle,
  Globe,
  Info,
  ShieldAlert,
  Sparkles,
  Terminal,
  Upload
} from "lucide-react"
import { Bullet, GlassBadge, cn } from "@/components/Frost"
import { clockTime, eventTypeLabel, fileLocation, shortUrl } from "@/libs/zes-agent/format"
import { severityFrost } from "@/libs/zes-agent/severity"
import type { AgentEvent } from "@/libs/zes-agent/types"

const typeIcon = (event: AgentEvent) => {
  switch (event.type) {
    case "networkError":
      return Globe
    case "cspViolation":
      return ShieldAlert
    case "uncaughtException":
    case "unhandledRejection":
      return AlertOctagon
    case "resourceError":
      return AlertTriangle
    default:
      return event.level === "warn" ? AlertTriangle : event.level === "error" ? AlertOctagon : Info
  }
}

export const EventRow: React.FC<{
  event: AgentEvent
  selected?: boolean
  onSelect: (event: AgentEvent) => void
}> = ({ event, selected, onSelect }) => {
  const variant = severityFrost(event.severity)
  const Icon = event.type === "console" ? Terminal : typeIcon(event)

  return (
    <button
      type="button"
      onClick={() => onSelect(event)}
      className={cn(
        "group w-full rounded-lg border px-3 py-2.5 text-left transition-all duration-200",
        "glass-frost-" + variant,
        selected
          ? "ring-2 ring-blue-500/40 dark:ring-blue-400/40"
          : "hover:translate-x-0.5"
      )}>
      <div className="flex items-start gap-2.5">
        <div className="mt-0.5 shrink-0">
          <Icon
            className={cn(
              "h-3.5 w-3.5",
              variant === "red"
                ? "text-red-500 dark:text-red-400"
                : variant === "orange"
                  ? "text-orange-500 dark:text-orange-400"
                  : "text-blue-500 dark:text-blue-400"
            )}
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <GlassBadge variant={variant}>{eventTypeLabel(event)}</GlassBadge>
            {event.count > 1 ? (
              <span className="rounded-full bg-black/5 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-gray-600 dark:bg-white/10 dark:text-gray-300">
                ×{event.count}
              </span>
            ) : null}
            {event.analysis ? (
              <Sparkles className="h-3 w-3 text-violet-500 dark:text-violet-400" />
            ) : null}
            {event.forwarded ? (
              <Upload className="h-3 w-3 text-emerald-500/70 dark:text-emerald-400/70" />
            ) : null}
            <span className="ml-auto shrink-0 font-mono text-[10px] tabular-nums text-gray-500 dark:text-gray-500">
              {clockTime(event.timestamp)}
            </span>
          </div>

          <p className="mt-1 line-clamp-2 break-words font-mono text-[11px] leading-snug text-gray-800 dark:text-gray-200">
            {event.message}
          </p>

          <div className="mt-1 flex items-center gap-2 text-[10px] text-gray-500 dark:text-gray-500">
            {fileLocation(event) ? (
              <span className="truncate font-mono">{fileLocation(event)}</span>
            ) : null}
            {event.source.url ? (
              <span className="flex items-center gap-1 truncate">
                <Bullet variant={variant} className="h-1 w-1" />
                {shortUrl(event.source.url, 32)}
              </span>
            ) : null}
          </div>
        </div>
      </div>
    </button>
  )
}
