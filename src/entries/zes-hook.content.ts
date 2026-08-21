/**
 * ZES Browser Agent — MAIN-world capture hook.
 *
 * Runs in the page's own JS realm at `document_start` so it can:
 *   - wrap `console.*` before any app code caches a reference
 *   - see the real Error objects behind uncaught exceptions / rejections
 *   - observe `fetch` / `XMLHttpRequest` failures the DevTools panel would miss
 *     when the panel isn't open
 *
 * It never talks to `chrome.*` directly (MAIN world has no extension APIs).
 * Everything is posted to the ISOLATED-world relay via `window.postMessage`.
 */

const CHANNEL = "__ZES_AGENT__"

export default defineContentScript({
  matches: ["http://*/*", "https://*/*", "file://*/*"],
  runAt: "document_start",
  allFrames: true,
  world: "MAIN",
  main() {
    const w = window as any
    if (w.__zesAgentHookInstalled) return
    w.__zesAgentHookInstalled = true

    const post = (payload: Record<string, any>) => {
      try {
        window.postMessage({ source: CHANNEL, payload }, "*")
      } catch {
        /* structured-clone failure — drop the event rather than break the page */
      }
    }

    /* ---------------------------------------------------------------- utils */

    const MAX_ARG_LEN = 2_000

    const safeStringify = (value: unknown, depth = 0): string => {
      try {
        if (value === null) return "null"
        if (value === undefined) return "undefined"
        if (typeof value === "string") return value.slice(0, MAX_ARG_LEN)
        if (typeof value === "number" || typeof value === "boolean")
          return String(value)
        if (typeof value === "bigint") return `${value}n`
        if (typeof value === "symbol") return value.toString()
        if (typeof value === "function")
          return `[Function ${(value as Function).name || "anonymous"}]`
        if (value instanceof Error) {
          return `${value.name}: ${value.message}${
            value.stack ? `\n${value.stack}` : ""
          }`.slice(0, MAX_ARG_LEN)
        }
        if (value instanceof Element) {
          const el = value as Element
          const id = el.id ? `#${el.id}` : ""
          const cls =
            typeof el.className === "string" && el.className
              ? `.${el.className.trim().split(/\s+/).join(".")}`
              : ""
          return `<${el.tagName.toLowerCase()}${id}${cls}>`
        }
        if (depth > 2) return "[Object]"
        const seen = new WeakSet()
        return JSON.stringify(
          value,
          (_k, v) => {
            if (typeof v === "object" && v !== null) {
              if (seen.has(v)) return "[Circular]"
              seen.add(v)
            }
            if (v instanceof Error) {
              return { name: v.name, message: v.message, stack: v.stack }
            }
            return v
          }
        )?.slice(0, MAX_ARG_LEN) ?? String(value)
      } catch {
        try {
          return String(value).slice(0, MAX_ARG_LEN)
        } catch {
          return "[Unserializable]"
        }
      }
    }

    const cleanStack = (stack?: string): string | undefined => {
      if (!stack) return undefined
      return stack
        .split("\n")
        .filter((line) => !line.includes("zes-hook"))
        .slice(0, 30)
        .join("\n")
    }

    /* -------------------------------------------------------------- console */

    const original: Record<string, (...args: any[]) => void> = {}
    const methods = ["log", "info", "warn", "error", "debug"] as const

    methods.forEach((method) => {
      const fn = (console as any)[method]
      if (typeof fn !== "function") return
      original[method] = fn.bind(console)

      ;(console as any)[method] = function (...args: any[]) {
        original[method](...args)
        try {
          const formatted = args.map((a) => safeStringify(a))
          const errorArg = args.find((a) => a instanceof Error) as
            | Error
            | undefined
          post({
            type: "console",
            level: method,
            message: formatted.join(" ").slice(0, MAX_ARG_LEN),
            args: formatted,
            stack:
              cleanStack(errorArg?.stack) ??
              (method === "error" || method === "warn"
                ? cleanStack(new Error().stack)
                : undefined),
            url: location.href,
            title: document.title,
            timestamp: Date.now()
          })
        } catch {
          /* never let instrumentation break the page */
        }
      }
    })

    /* -------------------------------------------------- uncaught exceptions */

    window.addEventListener(
      "error",
      (event) => {
        // Resource load failures (img/script/link) have a target but no error.
        const target = event.target as any
        if (target && target !== window && target.tagName) {
          post({
            type: "resourceError",
            level: "error",
            message: `Failed to load ${target.tagName.toLowerCase()}: ${
              target.src || target.href || "(unknown)"
            }`,
            url: location.href,
            title: document.title,
            filename: target.src || target.href,
            timestamp: Date.now()
          })
          return
        }

        post({
          type: "uncaughtException",
          level: "error",
          message: event.message || String(event.error) || "Uncaught error",
          stack: cleanStack(event.error?.stack),
          url: location.href,
          title: document.title,
          filename: event.filename,
          lineno: event.lineno,
          colno: event.colno,
          timestamp: Date.now()
        })
      },
      true
    )

    /* ------------------------------------------- unhandled promise rejects */

    window.addEventListener("unhandledrejection", (event) => {
      const reason: any = event.reason
      post({
        type: "unhandledRejection",
        level: "error",
        message:
          reason?.message ??
          (typeof reason === "string" ? reason : safeStringify(reason)),
        stack: cleanStack(reason?.stack),
        url: location.href,
        title: document.title,
        timestamp: Date.now()
      })
    })

    /* ------------------------------------------------------ CSP violations */

    document.addEventListener("securitypolicyviolation", (event: any) => {
      post({
        type: "cspViolation",
        level: "error",
        message: `CSP violation: ${event.violatedDirective} blocked ${event.blockedURI}`,
        url: location.href,
        title: document.title,
        filename: event.sourceFile,
        lineno: event.lineNumber,
        colno: event.columnNumber,
        timestamp: Date.now()
      })
    })

    /* ------------------------------------------------ fetch / XHR failures */

    const originalFetch = window.fetch
    if (typeof originalFetch === "function") {
      window.fetch = async function (...args: Parameters<typeof fetch>) {
        const started = Date.now()
        const input = args[0]
        const requestUrl =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : (input as Request)?.url
        const method =
          (args[1] as RequestInit | undefined)?.method ??
          (typeof input === "object" && "method" in (input as any)
            ? (input as Request).method
            : "GET")

        try {
          const response = await originalFetch.apply(this, args as any)
          if (!response.ok) {
            post({
              type: "networkError",
              level: "error",
              message: `${method} ${requestUrl} → ${response.status} ${response.statusText}`,
              url: location.href,
              title: document.title,
              network: {
                requestUrl,
                method,
                status: response.status,
                statusText: response.statusText,
                durationMs: Date.now() - started,
                initiator: "fetch"
              },
              timestamp: Date.now()
            })
          }
          return response
        } catch (error: any) {
          post({
            type: "networkError",
            level: "error",
            message: `${method} ${requestUrl} failed: ${error?.message ?? error}`,
            stack: cleanStack(error?.stack),
            url: location.href,
            title: document.title,
            network: {
              requestUrl,
              method,
              status: 0,
              statusText: "Network failure",
              durationMs: Date.now() - started,
              initiator: "fetch"
            },
            timestamp: Date.now()
          })
          throw error
        }
      } as typeof fetch
    }

    const OriginalXHR = window.XMLHttpRequest
    if (typeof OriginalXHR === "function") {
      const openOriginal = OriginalXHR.prototype.open
      const sendOriginal = OriginalXHR.prototype.send

      OriginalXHR.prototype.open = function (
        method: string,
        url: string | URL,
        ...rest: any[]
      ) {
        ;(this as any).__zes = { method, url: String(url), started: 0 }
        return openOriginal.call(this, method, url as any, ...(rest as []))
      } as any

      OriginalXHR.prototype.send = function (...args: any[]) {
        const meta = (this as any).__zes
        if (meta) {
          meta.started = Date.now()
          this.addEventListener("loadend", () => {
            const status = this.status
            if (status === 0 || status >= 400) {
              post({
                type: "networkError",
                level: "error",
                message: `${meta.method} ${meta.url} → ${status || "network failure"} ${
                  this.statusText || ""
                }`.trim(),
                url: location.href,
                title: document.title,
                network: {
                  requestUrl: meta.url,
                  method: meta.method,
                  status,
                  statusText: this.statusText || "Network failure",
                  durationMs: Date.now() - meta.started,
                  initiator: "xhr"
                },
                timestamp: Date.now()
              })
            }
          })
        }
        return sendOriginal.apply(this, args as [])
      } as any
    }
  }
})
