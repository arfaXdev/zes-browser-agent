import type {
  AgentCommandName,
  AgentCommandRequest,
  AgentCommandResult,
  AgentSettings
} from "./types"
import { DANGEROUS_COMMANDS, MUTATING_COMMANDS } from "./types"
import { redactText } from "./redact"

/* -------------------------------------------------------------------------- */
/* Injected page functions (serialised into the tab by chrome.scripting)       */
/* -------------------------------------------------------------------------- */

const pageClick = (selector: string, index: number) => {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(selector))
  const el = nodes[index || 0]
  if (!el) throw new Error(`No element matched ${selector}[${index || 0}]`)
  el.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior })
  el.click()
  return { clicked: true, tag: el.tagName.toLowerCase(), text: (el.innerText || "").slice(0, 120) }
}

const pageFill = (selector: string, value: string, submit: boolean) => {
  const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)
  if (!el) throw new Error(`No element matched ${selector}`)
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set
  el.focus()
  if (setter) setter.call(el, value)
  else el.value = value
  // React/Vue-friendly: fire the events frameworks actually listen for.
  el.dispatchEvent(new Event("input", { bubbles: true }))
  el.dispatchEvent(new Event("change", { bubbles: true }))
  if (submit) el.form?.requestSubmit?.()
  return { filled: true, selector, length: value.length }
}

const pageSubmit = (selector: string) => {
  const form = selector
    ? document.querySelector<HTMLFormElement>(selector)
    : document.querySelector<HTMLFormElement>("form")
  if (!form) throw new Error("No form found")
  form.requestSubmit ? form.requestSubmit() : form.submit()
  return { submitted: true }
}

const pageScrollTo = (selector: string | undefined, top: number | undefined) => {
  if (selector) {
    const el = document.querySelector(selector)
    if (!el) throw new Error(`No element matched ${selector}`)
    el.scrollIntoView({ block: "center", behavior: "smooth" })
    return { scrolledTo: selector }
  }
  window.scrollTo({ top: top ?? document.body.scrollHeight, behavior: "smooth" })
  return { scrolledTo: top ?? "bottom" }
}

const pageWaitForSelector = (selector: string, timeout: number) =>
  new Promise<{ found: boolean; waitedMs: number }>((resolve, reject) => {
    const started = Date.now()
    if (document.querySelector(selector)) {
      resolve({ found: true, waitedMs: 0 })
      return
    }
    const observer = new MutationObserver(() => {
      if (document.querySelector(selector)) {
        observer.disconnect()
        clearTimeout(timer)
        resolve({ found: true, waitedMs: Date.now() - started })
      }
    })
    const timer = setTimeout(() => {
      observer.disconnect()
      reject(new Error(`Timed out after ${timeout}ms waiting for ${selector}`))
    }, timeout)
    observer.observe(document.documentElement, { childList: true, subtree: true })
  })

const pageGetContent = (maxChars: number) => ({
  title: document.title,
  url: location.href,
  text: (document.body?.innerText || "").slice(0, maxChars)
})

const pageGetDom = (selector: string | undefined, maxChars: number) => {
  const root = selector ? document.querySelector(selector) : document.documentElement
  if (!root) throw new Error(`No element matched ${selector}`)
  return {
    selector: selector || "html",
    html: root.outerHTML.slice(0, maxChars)
  }
}

const pageQueryAll = (selector: string, limit: number) => {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(selector)).slice(
    0,
    limit
  )
  return nodes.map((el, i) => ({
    index: i,
    tag: el.tagName.toLowerCase(),
    id: el.id || undefined,
    className: typeof el.className === "string" ? el.className : undefined,
    text: (el.innerText || "").trim().slice(0, 120),
    href: (el as HTMLAnchorElement).href || undefined,
    visible: !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length)
  }))
}

const pageHighlight = (selector: string, durationMs: number) => {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(selector))
  if (!nodes.length) throw new Error(`No element matched ${selector}`)
  nodes.forEach((el) => {
    const prev = el.style.outline
    const prevOffset = el.style.outlineOffset
    el.style.outline = "2px solid rgba(59,130,246,0.9)"
    el.style.outlineOffset = "2px"
    setTimeout(() => {
      el.style.outline = prev
      el.style.outlineOffset = prevOffset
    }, durationMs)
  })
  nodes[0].scrollIntoView({ block: "center", behavior: "smooth" })
  return { highlighted: nodes.length }
}

const pageEvaluate = (expression: string) => {
  // eslint-disable-next-line no-new-func
  const fn = new Function(`return (${expression})`)
  const value = fn()
  try {
    return JSON.parse(JSON.stringify(value ?? null))
  } catch {
    return String(value)
  }
}

/* -------------------------------------------------------------------------- */
/* Permission gate                                                             */
/* -------------------------------------------------------------------------- */

export interface GateDecision {
  allowed: boolean
  /** Only meaningful when `allowed` is true. */
  requiresApproval?: boolean
  /** Populated when `allowed` is false. */
  reason?: string
}

export const gateCommand = (
  command: AgentCommandName,
  settings: AgentSettings
): GateDecision => {
  if (!settings.enabled) {
    return { allowed: false, reason: "ZES agent is disabled" }
  }
  if (!settings.consentGranted) {
    return { allowed: false, reason: "User consent has not been granted" }
  }
  if (DANGEROUS_COMMANDS.includes(command) && !settings.allowedCommands.includes(command)) {
    return {
      allowed: false,
      reason: `'${command}' is disabled. Enable it explicitly in ZES Agent settings.`
    }
  }
  if (!settings.allowedCommands.includes(command)) {
    return { allowed: false, reason: `'${command}' is not in the allow-list` }
  }
  return {
    allowed: true,
    requiresApproval:
      settings.requireApproval && MUTATING_COMMANDS.includes(command)
  }
}

/* -------------------------------------------------------------------------- */
/* Executor                                                                    */
/* -------------------------------------------------------------------------- */

const resolveTabId = async (requested?: number): Promise<number> => {
  if (typeof requested === "number") return requested
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab?.id) throw new Error("No active tab available")
  return tab.id
}

const exec = async <A extends any[], R>(
  tabId: number,
  func: (...args: A) => R,
  args: A
): Promise<R> => {
  const [injection] = await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    func: func as any,
    args
  })
  if (!injection) throw new Error("Script injection returned no result")
  if ((injection as any).error) throw new Error(String((injection as any).error))
  return injection.result as R
}

export const executeCommand = async (
  request: AgentCommandRequest
): Promise<AgentCommandResult> => {
  const started = Date.now()
  const { command } = request
  const params = request.params ?? {}

  const done = (ok: boolean, payload: { result?: any; error?: string; tabId?: number }): AgentCommandResult => ({
    commandId: request.commandId,
    command,
    ok,
    result: payload.result,
    error: payload.error,
    tabId: payload.tabId,
    durationMs: Date.now() - started,
    timestamp: Date.now()
  })

  try {
    switch (command) {
      /* ---- browser-level commands (no tab injection) --------------------- */
      case "listTabs": {
        const tabs = await chrome.tabs.query({})
        return done(true, {
          result: tabs.map((t) => ({
            id: t.id,
            title: t.title,
            url: t.url,
            active: t.active,
            windowId: t.windowId,
            status: t.status
          }))
        })
      }

      case "openTab": {
        const tab = await chrome.tabs.create({
          url: params.url,
          active: params.active ?? true
        })
        return done(true, { result: { tabId: tab.id, url: tab.url }, tabId: tab.id })
      }

      case "closeTab": {
        const tabId = await resolveTabId(request.tabId ?? params.tabId)
        await chrome.tabs.remove(tabId)
        return done(true, { result: { closed: tabId }, tabId })
      }

      case "activateTab": {
        const tabId = await resolveTabId(request.tabId ?? params.tabId)
        const tab = await chrome.tabs.update(tabId, { active: true })
        if (tab?.windowId != null) {
          await chrome.windows.update(tab.windowId, { focused: true })
        }
        return done(true, { result: { activated: tabId }, tabId })
      }

      case "log": {
        // Surfaced in the panel's agent console, not the page.
        return done(true, { result: { message: String(params.message ?? "") } })
      }

      /* ---- tab-scoped commands ------------------------------------------- */
      case "navigate": {
        const tabId = await resolveTabId(request.tabId)
        if (!params.url) throw new Error("navigate requires params.url")
        await chrome.tabs.update(tabId, { url: params.url })
        return done(true, { result: { navigatedTo: params.url }, tabId })
      }

      case "reload": {
        const tabId = await resolveTabId(request.tabId)
        await chrome.tabs.reload(tabId, { bypassCache: !!params.bypassCache })
        return done(true, { result: { reloaded: true }, tabId })
      }

      case "back": {
        const tabId = await resolveTabId(request.tabId)
        await chrome.tabs.goBack(tabId)
        return done(true, { result: { back: true }, tabId })
      }

      case "click": {
        const tabId = await resolveTabId(request.tabId)
        if (!params.selector) throw new Error("click requires params.selector")
        const result = await exec(tabId, pageClick, [params.selector, params.index ?? 0])
        return done(true, { result, tabId })
      }

      case "fill":
      case "setValue": {
        const tabId = await resolveTabId(request.tabId)
        if (!params.selector) throw new Error(`${command} requires params.selector`)
        const result = await exec(tabId, pageFill, [
          params.selector,
          String(params.value ?? ""),
          !!params.submit
        ])
        return done(true, { result, tabId })
      }

      case "submit": {
        const tabId = await resolveTabId(request.tabId)
        const result = await exec(tabId, pageSubmit, [params.selector ?? ""])
        return done(true, { result, tabId })
      }

      case "scrollTo": {
        const tabId = await resolveTabId(request.tabId)
        const result = await exec(tabId, pageScrollTo, [params.selector, params.top])
        return done(true, { result, tabId })
      }

      case "waitForSelector": {
        const tabId = await resolveTabId(request.tabId)
        if (!params.selector) throw new Error("waitForSelector requires params.selector")
        const result = await exec(tabId, pageWaitForSelector, [
          params.selector,
          Math.min(30_000, params.timeout ?? 5_000)
        ])
        return done(true, { result, tabId })
      }

      case "getPageContent": {
        const tabId = await resolveTabId(request.tabId)
        const raw = await exec(tabId, pageGetContent, [
          Math.min(200_000, params.maxChars ?? 20_000)
        ])
        return done(true, {
          result: { ...raw, text: redactText(raw.text) },
          tabId
        })
      }

      case "getDom": {
        const tabId = await resolveTabId(request.tabId)
        const raw = await exec(tabId, pageGetDom, [
          params.selector,
          Math.min(500_000, params.maxChars ?? 50_000)
        ])
        return done(true, { result: { ...raw, html: redactText(raw.html) }, tabId })
      }

      case "querySelectorAll": {
        const tabId = await resolveTabId(request.tabId)
        if (!params.selector) throw new Error("querySelectorAll requires params.selector")
        const result = await exec(tabId, pageQueryAll, [
          params.selector,
          Math.min(200, params.limit ?? 30)
        ])
        return done(true, { result, tabId })
      }

      case "highlight": {
        const tabId = await resolveTabId(request.tabId)
        if (!params.selector) throw new Error("highlight requires params.selector")
        const result = await exec(tabId, pageHighlight, [
          params.selector,
          Math.min(10_000, params.durationMs ?? 2_000)
        ])
        return done(true, { result, tabId })
      }

      case "screenshot": {
        const tabId = await resolveTabId(request.tabId)
        const tab = await chrome.tabs.get(tabId)
        const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId!, {
          format: "png"
        })
        return done(true, {
          result: { dataUrl, bytes: dataUrl.length },
          tabId
        })
      }

      case "evaluate": {
        const tabId = await resolveTabId(request.tabId)
        if (!params.expression) throw new Error("evaluate requires params.expression")
        const result = await exec(tabId, pageEvaluate, [String(params.expression)])
        return done(true, { result, tabId })
      }

      default:
        return done(false, { error: `Unknown command: ${command}` })
    }
  } catch (e: any) {
    return done(false, { error: e?.message ?? String(e) })
  }
}
