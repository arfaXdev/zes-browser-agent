import { describe, expect, it } from "vitest"
import {
  AGENT_COMMANDS,
  ZES_PROTOCOL_VERSION,
  envelope,
  parseClientMessage
} from "../src/protocol.js"
import { makeEvent } from "./helpers.js"

describe("envelope", () => {
  it("stamps version, unique id and timestamp", () => {
    const a = envelope({ type: "ping" })
    const b = envelope({ type: "ping" })

    expect(a.v).toBe(ZES_PROTOCOL_VERSION)
    expect(a.type).toBe("ping")
    expect(typeof a.ts).toBe("number")
    expect(a.id).not.toBe(b.id)
  })

  it("does not let the payload clobber the envelope type", () => {
    const message = envelope({ type: "error", code: "boom", message: "bad" })
    expect(message.type).toBe("error")
    expect(message.code).toBe("boom")
  })
})

describe("parseClientMessage", () => {
  it("rejects non-objects and unknown types", () => {
    expect(parseClientMessage(null)).toBeNull()
    expect(parseClientMessage("register")).toBeNull()
    expect(parseClientMessage(42)).toBeNull()
    expect(parseClientMessage({})).toBeNull()
    expect(parseClientMessage({ type: "drop-tables" })).toBeNull()
  })

  it("requires an extensionId on register", () => {
    expect(parseClientMessage({ type: "register" })).toBeNull()
    expect(parseClientMessage({ type: "register", extensionId: 7 })).toBeNull()

    const ok = parseClientMessage({
      type: "register",
      extensionId: "abc",
      token: "t"
    })
    expect(ok?.type).toBe("register")
  })

  it("requires an events array", () => {
    expect(parseClientMessage({ type: "events" })).toBeNull()
    expect(parseClientMessage({ type: "events", events: {} })).toBeNull()
    expect(
      parseClientMessage({ type: "events", events: [makeEvent()] })
    ).not.toBeNull()
  })

  it("requires object payloads for results and analysis requests", () => {
    expect(parseClientMessage({ type: "command.result" })).toBeNull()
    expect(
      parseClientMessage({ type: "command.result", result: { ok: true } })
    ).not.toBeNull()

    expect(parseClientMessage({ type: "analysis.request" })).toBeNull()
    expect(
      parseClientMessage({ type: "analysis.request", event: makeEvent() })
    ).not.toBeNull()
  })

  it("accepts a bare pong", () => {
    expect(parseClientMessage({ type: "pong" })?.type).toBe("pong")
  })
})

describe("AGENT_COMMANDS", () => {
  it("has no duplicates and covers the documented set", () => {
    expect(new Set(AGENT_COMMANDS).size).toBe(AGENT_COMMANDS.length)
    for (const name of ["click", "fill", "navigate", "reload", "getPageContent"]) {
      expect(AGENT_COMMANDS).toContain(name)
    }
  })
})
