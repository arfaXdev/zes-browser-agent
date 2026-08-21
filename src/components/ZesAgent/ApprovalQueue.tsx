import React from "react"
import { Check, ShieldQuestion, X } from "lucide-react"
import { GlassButton, GlassSectionTitle } from "@/components/Frost"
import type { AgentCommandRequest } from "@/libs/zes-agent/types"

const describe = (request: AgentCommandRequest) => {
  const p = request.params ?? {}
  switch (request.command) {
    case "click":
      return `click ${p.selector ?? "?"}`
    case "fill":
    case "setValue":
      return `type into ${p.selector ?? "?"}`
    case "navigate":
      return `navigate to ${p.url ?? "?"}`
    case "openTab":
      return `open ${p.url ?? "new tab"}`
    case "closeTab":
      return `close tab ${request.tabId ?? "?"}`
    case "evaluate":
      return `run script: ${String(p.expression ?? p.code ?? "").slice(0, 80)}`
    default:
      return request.command
  }
}

/** Phase 8: nothing that mutates the page runs without an explicit click. */
export const ApprovalQueue: React.FC<{
  requests: AgentCommandRequest[]
  onDecide: (commandId: string, approved: boolean) => void
}> = ({ requests, onDecide }) => {
  if (!requests.length) return null

  return (
    <div className="glass-frost-orange rounded-xl p-3">
      <GlassSectionTitle variant="orange">
        Approval required ({requests.length})
      </GlassSectionTitle>
      <div className="space-y-2">
        {requests.map((request) => (
          <div
            key={request.commandId}
            className="flex items-center gap-2 rounded-lg bg-white/40 px-2.5 py-2 dark:bg-white/5">
            <ShieldQuestion className="h-3.5 w-3.5 shrink-0 text-orange-500 dark:text-orange-400" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-mono text-[11px] text-gray-800 dark:text-gray-200">
                {describe(request)}
              </div>
              {request.tabId != null ? (
                <div className="text-[10px] text-gray-500">tab #{request.tabId}</div>
              ) : null}
            </div>
            <GlassButton
              size="sm"
              variant="success"
              icon={Check}
              onClick={() => onDecide(request.commandId!, true)}>
              Allow
            </GlassButton>
            <GlassButton
              size="sm"
              variant="destructive"
              icon={X}
              onClick={() => onDecide(request.commandId!, false)}>
              Deny
            </GlassButton>
          </div>
        ))}
      </div>
    </div>
  )
}
