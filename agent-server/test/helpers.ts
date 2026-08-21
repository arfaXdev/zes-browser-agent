import type { AgentEvent } from "../src/protocol.js"

let seq = 0

export const makeEvent = (overrides: Partial<AgentEvent> = {}): AgentEvent => {
  seq++
  return {
    id: `evt_${seq}`,
    fingerprint: `fp_${seq}`,
    type: "console",
    level: "error",
    severity: "error",
    message: `Something broke ${seq}`,
    source: { url: "https://example.test/app" },
    tabId: 1,
    timestamp: Date.now(),
    count: 1,
    ...overrides
  }
}
