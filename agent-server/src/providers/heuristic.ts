import type { AgentAnalysis } from "../protocol.js"
import type { AnalysisRequest, LlmProvider } from "./types.js"

interface Rule {
  test: RegExp
  summary: string
  rootCause: string
  suggestions: { title: string; detail: string }[]
  confidence: number
}

/**
 * Pattern-matched triage for the most common front-end failures.
 *
 * Used when no LLM is configured, and as the fallback when a provider call
 * fails — the panel always gets *something* actionable back.
 */
const RULES: Rule[] = [
  {
    // Two shapes in the wild: the legacy V8 wording ("...property 'x' of
    // undefined") and the current one ("...properties of undefined (reading
    // 'x')"). Firefox's "x is undefined" is caught too.
    test: /cannot read (?:property|properties) (?:['"]?\w+['"]? )?of (?:undefined|null)|['"]?\w+['"]? is (?:undefined|null)/i,
    summary:
      "Property access on a value that is undefined or null at the moment of the call.",
    rootCause:
      "The object is read before it has been assigned — typically async data used before it resolves, or a destructured prop that was never passed.",
    suggestions: [
      {
        title: "Add an optional-chaining guard",
        detail: "Use `obj?.prop` or an early return while the value is still empty."
      },
      {
        title: "Check the render/lifecycle order",
        detail:
          "If this is a component, make sure the fetch has resolved before the value is read, and provide an initial state."
      }
    ],
    confidence: 0.7
  },
  {
    test: /(\w+) is not a function/i,
    summary: "A value was called as a function but is not one.",
    rootCause:
      "Usually a wrong import shape (default vs named), a typo in the method name, or an API that changed between versions.",
    suggestions: [
      {
        title: "Verify the import",
        detail:
          "Check whether the module exports a default or a named binding, and log the value just before the call."
      },
      {
        title: "Confirm the API still exists",
        detail: "Check the library changelog for a rename or removal of this method."
      }
    ],
    confidence: 0.65
  },
  {
    test: /(\w+) is not defined/i,
    summary: "A referenced identifier does not exist in scope.",
    rootCause:
      "A missing import, a script that failed to load, or code written for a different environment (Node globals in the browser).",
    suggestions: [
      {
        title: "Add the missing import",
        detail: "Import the identifier explicitly rather than relying on a global."
      },
      {
        title: "Check the script actually loaded",
        detail:
          "A prior 404 on a script tag produces this error downstream — look for resource errors just before it."
      }
    ],
    confidence: 0.65
  },
  {
    test: /failed to fetch|network ?error|err_connection|load failed/i,
    summary: "A network request never completed.",
    rootCause:
      "The endpoint is unreachable, blocked by CORS, blocked by an extension, or the server is down.",
    suggestions: [
      {
        title: "Inspect the request in the Network tab",
        detail:
          "A CORS failure shows as a completed request with no readable response; a genuine outage shows no response at all."
      },
      {
        title: "Verify CORS headers",
        detail:
          "The server must return Access-Control-Allow-Origin for this page's origin, and answer the preflight OPTIONS."
      }
    ],
    confidence: 0.6
  },
  {
    test: /chunkloaderror|loading chunk \d+ failed|failed to fetch dynamically imported module/i,
    summary: "A lazily-loaded JavaScript chunk could not be downloaded.",
    rootCause:
      "Almost always a stale client after a redeploy — the page is asking for a hashed filename that no longer exists on the CDN.",
    suggestions: [
      {
        title: "Prompt the user to reload",
        detail:
          "Catch the chunk error at the router boundary and trigger a hard reload to pick up the new manifest."
      },
      {
        title: "Keep old chunks available",
        detail: "Retain previous build assets for a grace period after deploys."
      }
    ],
    confidence: 0.8
  },
  {
    test: /hydration failed|text content does not match|did not match/i,
    summary: "Server-rendered HTML did not match what the client rendered.",
    rootCause:
      "Non-deterministic output during render — dates, random values, `window` access, or locale differences between server and browser.",
    suggestions: [
      {
        title: "Move non-deterministic work into an effect",
        detail:
          "Render a stable placeholder on the server and fill in the browser-only value after mount."
      },
      {
        title: "Check for invalid HTML nesting",
        detail:
          "A <div> inside a <p> is restructured by the parser and reliably breaks hydration."
      }
    ],
    confidence: 0.7
  },
  {
    test: /content security policy|refused to (?:load|execute|connect)/i,
    summary: "The page's Content Security Policy blocked a resource or script.",
    rootCause:
      "The requested origin or inline script is not covered by the CSP directives currently served.",
    suggestions: [
      {
        title: "Add the origin to the relevant directive",
        detail:
          "Extend script-src / connect-src / style-src with the blocked origin, or serve the asset from your own domain."
      },
      {
        title: "Replace inline scripts with a nonce or hash",
        detail: "Avoid loosening the policy with 'unsafe-inline'."
      }
    ],
    confidence: 0.75
  },
  {
    test: /maximum call stack size exceeded/i,
    summary: "Infinite recursion exhausted the JavaScript call stack.",
    rootCause:
      "A function calls itself without a terminating condition — commonly a state update inside a render, or two effects triggering each other.",
    suggestions: [
      {
        title: "Find the cycle in the stack trace",
        detail: "The repeated frame pair at the top of the trace is the loop."
      },
      {
        title: "Check effect dependencies",
        detail:
          "An effect that sets state it also depends on will re-run forever unless the value is stabilised."
      }
    ],
    confidence: 0.7
  }
]

const networkAdvice = (status: number) => {
  if (status === 0)
    return {
      summary: "The request failed before a response was received.",
      rootCause: "DNS failure, connection refused, CORS preflight rejection, or the request was cancelled.",
      confidence: 0.5
    }
  if (status === 401 || status === 403)
    return {
      summary: `The server rejected the request as unauthorised (${status}).`,
      rootCause:
        "A missing, expired or wrong-scoped credential — or the session cookie is not being sent cross-origin.",
      confidence: 0.7
    }
  if (status === 404)
    return {
      summary: "The requested resource does not exist (404).",
      rootCause: "A wrong path, a missing deploy artefact, or an unhandled client-side route.",
      confidence: 0.7
    }
  if (status === 429)
    return {
      summary: "The client is being rate limited (429).",
      rootCause: "Too many requests in the current window — often a retry loop or an effect firing repeatedly.",
      confidence: 0.75
    }
  if (status >= 500)
    return {
      summary: `The server returned an error (${status}).`,
      rootCause: "The failure is server-side; the browser is only the messenger.",
      confidence: 0.6
    }
  return {
    summary: `The request failed with status ${status}.`,
    rootCause: "The server rejected the request as malformed or invalid.",
    confidence: 0.5
  }
}

export class HeuristicProvider implements LlmProvider {
  readonly name = "heuristic"
  readonly model = "rules-v1"
  readonly ready = true

  async analyze({ event }: AnalysisRequest): Promise<AgentAnalysis> {
    const base = {
      eventId: event.id,
      provider: this.name,
      model: this.model,
      createdAt: Date.now()
    }

    if (event.type === "networkError") {
      const status = event.network?.status ?? 0
      const advice = networkAdvice(status)
      return {
        ...base,
        summary: advice.summary,
        rootCause: advice.rootCause,
        confidence: advice.confidence,
        suggestions: [
          {
            title: "Replay the request",
            detail:
              "Re-issue it from the Network tab with the same headers to see whether the failure is deterministic."
          },
          {
            title: "Compare against a working call",
            detail: "Diff the headers and payload against a request to the same API that succeeds."
          }
        ]
      }
    }

    const rule = RULES.find((r) => r.test.test(event.message))
    if (rule) {
      return {
        ...base,
        summary: rule.summary,
        rootCause: rule.rootCause,
        confidence: rule.confidence,
        suggestions: rule.suggestions
      }
    }

    return {
      ...base,
      summary: `Unrecognised ${event.severity} from ${event.type}: ${event.message.slice(0, 300)}`,
      rootCause:
        "No rule matched this message. Configure an LLM provider (ZES_PROVIDER + API key) for a real diagnosis.",
      confidence: 0.2,
      suggestions: [
        {
          title: "Reproduce with the stack trace open",
          detail: "Enable 'Pause on exceptions' in DevTools and trigger the error again."
        },
        {
          title: "Enable an LLM provider",
          detail:
            "Set ANTHROPIC_API_KEY or OPENAI_API_KEY and restart the agent server for model-backed analysis."
        }
      ]
    }
  }
}
