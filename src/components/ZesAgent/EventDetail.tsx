import React from "react"
import { Check, Copy, Sparkles, X } from "lucide-react"
import {
  GlassBadge,
  GlassButton,
  GlassDivider,
  GlassSectionTitle,
  cn
} from "@/components/Frost"
import { eventToText, eventTypeLabel, relativeTime } from "@/libs/zes-agent/format"
import { severityFrost, severityLabel } from "@/libs/zes-agent/severity"
import type { AgentCommandRequest, AgentEvent } from "@/libs/zes-agent/types"

const Field: React.FC<{ label: string; value?: React.ReactNode }> = ({
  label,
  value
}) =>
  value ? (
    <div className="flex gap-2 py-0.5 text-[11px]">
      <span className="w-20 shrink-0 text-gray-500 dark:text-gray-500">{label}</span>
      <span className="min-w-0 flex-1 break-all font-mono text-gray-700 dark:text-gray-300">
        {value}
      </span>
    </div>
  ) : null

export const EventDetail: React.FC<{
  event: AgentEvent
  onClose: () => void
  onAnalyze: (eventId: string) => void
  onRunCommand: (request: AgentCommandRequest) => void
  agentConnected: boolean
}> = ({ event, onClose, onAnalyze, onRunCommand, agentConnected }) => {
  const [copied, setCopied] = React.useState(false)
  const variant = severityFrost(event.severity)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(eventToText(event))
      setCopied(true)
      setTimeout(() => setCopied(false), 1_500)
    } catch {
      /* clipboard blocked */
    }
  }

  return (
    <div className="glass-strong flex h-full flex-col rounded-xl">
      <div className="flex items-start justify-between gap-2 border-b border-white/10 p-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <GlassBadge variant={variant}>{severityLabel(event.severity)}</GlassBadge>
            <GlassBadge>{eventTypeLabel(event)}</GlassBadge>
            {event.count > 1 ? <GlassBadge>seen {event.count}×</GlassBadge> : null}
          </div>
          <p className="mt-2 break-words font-mono text-xs leading-relaxed text-gray-800 dark:text-gray-100">
            {event.message}
          </p>
        </div>
        <button
          onClick={onClose}
          aria-label="Close details"
          className="glass-btn shrink-0 rounded-lg p-1.5">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="frost-scroll min-h-0 flex-1 overflow-y-auto p-3">
        <Field label="When" value={`${relativeTime(event.timestamp)} · ${new Date(event.timestamp).toLocaleTimeString()}`} />
        <Field label="Page" value={event.source.url} />
        <Field label="Title" value={event.pageTitle} />
        <Field
          label="Source"
          value={
            event.source.filename
              ? `${event.source.filename}${
                  event.source.lineno != null ? `:${event.source.lineno}` : ""
                }${event.source.colno != null ? `:${event.source.colno}` : ""}`
              : undefined
          }
        />
        <Field label="Tab" value={event.tabId != null ? `#${event.tabId}` : undefined} />

        {event.network ? (
          <>
            <GlassDivider />
            <GlassSectionTitle variant={variant}>Request</GlassSectionTitle>
            <Field label="Method" value={event.network.method} />
            <Field
              label="Status"
              value={`${event.network.status ?? "—"} ${event.network.statusText ?? ""}`}
            />
            <Field
              label="Duration"
              value={
                event.network.durationMs != null
                  ? `${event.network.durationMs} ms`
                  : undefined
              }
            />
            <Field label="Initiator" value={event.network.initiator} />
          </>
        ) : null}

        {event.args?.length ? (
          <>
            <GlassDivider />
            <GlassSectionTitle variant="blue">Arguments</GlassSectionTitle>
            <div className="space-y-1">
              {event.args.map((arg, i) => (
                <pre
                  key={i}
                  className="frost-scroll glass overflow-x-auto rounded-lg p-2 font-mono text-[10px] leading-relaxed text-gray-700 dark:text-gray-300">
                  {arg}
                </pre>
              ))}
            </div>
          </>
        ) : null}

        {event.stack ? (
          <>
            <GlassDivider />
            <GlassSectionTitle variant="red">Stack trace</GlassSectionTitle>
            <pre className="frost-scroll glass max-h-56 overflow-auto rounded-lg p-2 font-mono text-[10px] leading-relaxed text-gray-700 dark:text-gray-300">
              {event.stack}
            </pre>
          </>
        ) : null}

        {event.analysis ? (
          <>
            <GlassDivider />
            <GlassSectionTitle variant="green">
              AI analysis
              {event.analysis.model ? (
                <span className="ml-1.5 font-normal normal-case text-gray-500">
                  {event.analysis.provider}/{event.analysis.model}
                </span>
              ) : null}
            </GlassSectionTitle>
            <div className="glass-frost-green rounded-lg p-3">
              <p className="text-[11px] leading-relaxed text-gray-800 dark:text-gray-200">
                {event.analysis.summary}
              </p>
              {event.analysis.rootCause ? (
                <p className="mt-2 text-[11px] leading-relaxed text-gray-700 dark:text-gray-300">
                  <span className="font-semibold">Root cause: </span>
                  {event.analysis.rootCause}
                </p>
              ) : null}
              {event.analysis.suggestions?.length ? (
                <ul className="mt-2 space-y-1.5">
                  {event.analysis.suggestions.map((s, i) => (
                    <li key={i} className="text-[11px]">
                      <div className="font-medium text-gray-800 dark:text-gray-200">
                        {s.title}
                      </div>
                      {s.detail ? (
                        <div className="text-gray-600 dark:text-gray-400">
                          {s.detail}
                        </div>
                      ) : null}
                      {s.command ? (
                        <GlassButton
                          size="sm"
                          variant="primary"
                          className="mt-1"
                          onClick={() => onRunCommand(s.command!)}>
                          Run {s.command.command}
                        </GlassButton>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
              {typeof event.analysis.confidence === "number" ? (
                <div className="mt-2 text-[10px] text-gray-500">
                  confidence {Math.round(event.analysis.confidence * 100)}%
                </div>
              ) : null}
            </div>
          </>
        ) : null}
      </div>

      <div className="flex items-center gap-2 border-t border-white/10 p-2.5">
        <GlassButton
          size="sm"
          variant="primary"
          icon={Sparkles}
          disabled={!agentConnected}
          title={agentConnected ? undefined : "Connect to the local agent first"}
          onClick={() => onAnalyze(event.id)}>
          {event.analysis ? "Re-analyze" : "Analyze"}
        </GlassButton>
        <GlassButton size="sm" icon={copied ? Check : Copy} onClick={copy}>
          {copied ? "Copied" : "Copy"}
        </GlassButton>
      </div>
    </div>
  )
}
