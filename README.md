<p align="center">
    <h1 align="center">ZES Browser Agent</h1>
</p>

<p align="center">
    Catch front-end errors in DevTools, diagnose them with an LLM, and let the agent drive the page back.
</p>

---

ZES Browser Agent is a Chromium extension that watches a page for runtime
failures — console errors, uncaught exceptions, unhandled promise rejections
and failed network requests — and streams them to an agent server running on
your own machine. The server explains what broke, and can send automation
commands (click, fill, navigate, read the DOM) back into the tab to reproduce
or verify a fix.

Everything runs over loopback. No page content leaves your machine unless you
configure a hosted LLM provider yourself.

It is built on top of [Page Assist](https://github.com/n4ze3m/page-assist), so
you also get its sidebar, Web UI and local-model chat. The agent is an
additive module — none of that was removed.

## Contents

- [Features](#features)
- [Install](#install)
- [Quick start](#quick-start)
- [Using the DevTools panel](#using-the-devtools-panel)
- [Configuration](#configuration)
- [Automation commands](#automation-commands)
- [HTTP control API](#http-control-api)
- [How it works](#how-it-works)
- [Security](#security)
- [Development](#development)
- [Troubleshooting](#troubleshooting)
- [Browser support](#browser-support)
- [Credits and license](#credits-and-license)

## Features

**Error capture**

- `console.error` / `warn` / `log` / `info` / `debug`, with the stack the
  browser actually saw.
- Uncaught exceptions and unhandled promise rejections, including the real
  `Error` object rather than a stringified copy.
- Failed network requests (status ≥ 400, plus requests that never completed).
- CSP violations and failed resource loads.
- Severity is classified automatically — a `TypeError: cannot read properties
  of undefined` is treated as critical, a `console.warn` is not.
- Duplicate errors collapse into a single row with a count, so a render loop
  firing 400 times doesn't bury everything else.

**Diagnosis**

- Pluggable providers: Anthropic (Claude), OpenAI / Codex, or a local Ollama.
- A rule-based provider ships as a fallback, so the panel is still useful with
  no API key and no network access. It recognises the common front-end
  failures — null dereference, undefined function, chunk-load errors,
  hydration mismatches, CSP blocks, stack overflows, and HTTP status classes.
- Related events are passed as context, so the model sees the failure in the
  sequence it actually occurred in.

**Automation**

- 21 commands, from `click` and `fill` to `getPageContent` and `listTabs`.
- Mutating commands are approval-gated by default: they queue in the panel and
  wait for you.
- Multi-tab targeting — the panel is scoped to the tab its DevTools window is
  attached to.

**Interface**

- A DevTools panel built on the ZES Frost glassmorphic design system, with an
  event list, detail view, AI responses, an approval queue and a command
  console.
- The same settings are available at **Settings → Browser Agent** in the Web UI.

## Install

This fork is not on any extension store — the store listings for Page Assist
will give you the upstream extension **without** the agent. Build it yourself.

### Prerequisites

- [Node.js](https://nodejs.org) 18 or newer
- [Bun](https://bun.sh) — optional, only for the combined `build` script
- An LLM provider — optional. Pick one:
  - An Anthropic or OpenAI API key
  - [Ollama](https://ollama.com) running locally
  - Nothing, and use the built-in rule-based provider

### Build the extension

```bash
git clone https://github.com/arfaXdev/zes-browser-agent.git
cd zes-browser-agent

npm install
npm run build:chrome
```

The unpacked extension lands under `build/` — wxt writes one subfolder per
target, so Chrome's is `build/chrome-mv3`.

> `npm run build` (no suffix) builds all three targets but shells out to `bun`.
> Without Bun installed, use the per-target scripts: `build:chrome`,
> `build:edge`, `build:firefox`.

### Load it

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. **Load unpacked** → select the folder under `build/` that contains
   `manifest.json`.

## Quick start

**1. Start the agent server.**

```bash
cd agent-server
npm install
npm start
```

It binds `127.0.0.1:5051` and prints a token on startup:

```
  ZES Agent Server
  websocket  ws://127.0.0.1:5051
  http api   http://127.0.0.1:5051/health
  provider   heuristic · rules-v1  (no LLM configured)
  token      4f9c2a1e8b7d6035...
```

A token is minted fresh on every start unless you set one. To keep it stable
so you aren't re-pasting it, put `ZES_AGENT_TOKEN=...` in `agent-server/.env`
(copy `.env.example` to start).

**2. Point the extension at it.**

Open the extension's Web UI → **Settings → Browser Agent**, paste the token,
and toggle **Agent enabled**.

**3. Open the panel.**

Open DevTools on any page and switch to the **ZES Agent** tab. Grant consent
when prompted — the agent captures nothing until you do.

**4. Reload the page.**

The capture hook installs at `document_start`, so errors thrown during initial
load are only caught on a reload after the agent is enabled.

## Using the DevTools panel

The panel has three tabs.

### Events

Live list of everything captured for the inspected tab, newest first, with
counters for critical / errors / network / relayed across the top. Click a row
to expand the stack trace, source location, network details and the AI
analysis.

Also here: **Export** dumps the filtered events as JSON, and **Clear** empties
the buffer.

### Commands

Run an automation command against the inspected tab, with the right parameter
fields for whichever command you pick. This tab also holds the approval queue —
when the server requests a mutating command it appears here with a badge, and
nothing runs until you approve it.

### Settings

The same settings as the options page, so you can adjust capture scope without
leaving DevTools. Changes sync live between the two.

- **Connection** — agent URL, auth token, auto-connect.
- **Capture** — minimum severity, whether to include `console.log`, whether to
  capture network failures, duplicate collapsing, rate limit, buffer size.
- **Scope** — allowed and blocked origin globs. Blocked always wins.
- **Safety** — secret redaction, approval requirement.
- **Consent** — the master enable and the consent grant.

## Configuration

### Extension defaults

| Setting | Default | Notes |
| --- | --- | --- |
| Agent enabled | off | Nothing is captured until you turn this on |
| Consent granted | off | Prompted once in the panel |
| Agent URL | `ws://127.0.0.1:5051` | Loopback only |
| Minimum severity | `warning` | `info` captures everything |
| Capture console logs | off | `log` / `info` / `debug` are noisy |
| Capture network | on | Status ≥ 400 and failed requests |
| Collapse duplicates | on | 15-second dedupe window |
| Rate limit | 120 events/min | `0` disables |
| Buffer size | 500 | Events kept in memory |
| Blocked origins | `chrome://*`, `chrome-extension://*`, `about:*` | |
| Require approval | on | For mutating commands |
| Redact secrets | on | Tokens and keys stripped before sending |

`screenshot`, `closeTab` and `evaluate` are disabled by default and must be
enabled explicitly.

### Server environment

Every value is optional. Copy `agent-server/.env.example` to `.env`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `ZES_HOST` | `127.0.0.1` | Bind address. Keep it loopback |
| `ZES_PORT` | `5051` | HTTP + WebSocket port |
| `ZES_AGENT_TOKEN` | random per start | Set to keep it stable |
| `ZES_DISABLE_AUTH` | `0` | Dev escape hatch; no token at all |
| `ZES_PROVIDER` | inferred | `none`, `anthropic`, `openai`, `codex`, `ollama` |
| `ZES_MODEL` | per provider | `claude-sonnet-4-20250514`, `gpt-4o-mini`, `llama3.1` |
| `ANTHROPIC_API_KEY` | — | Selects Anthropic when present |
| `OPENAI_API_KEY` | — | Selects OpenAI when present |
| `ZES_API_KEY` | — | Generic override, wins over both |
| `ZES_BASE_URL` | — | OpenAI-compatible gateway or remote Ollama |
| `ZES_AUTO_ANALYZE` | `0` | Analyse critical events on arrival. Costs money on hosted providers |
| `ZES_ANALYSIS_RATE_LIMIT` | `10` | LLM calls per minute |
| `ZES_MESSAGE_RATE_LIMIT` | `600` | Messages per minute per connection |
| `ZES_BUFFER_SIZE` | `1000` | Events retained server-side |
| `ZES_VERBOSE` | `0` | Log every message |

The provider is inferred from whichever key is present, in the order
`ZES_PROVIDER` → `ANTHROPIC_API_KEY` → `OPENAI_API_KEY` → `OLLAMA_HOST` →
none. If the chosen provider isn't reachable, the server falls back to the
rule-based one rather than refusing to start.

CLI flags override the environment:

```bash
npm start -- --port 5099 --provider ollama --model llama3.1 --verbose
npm start -- --no-auth            # local dev only
npm start -- --help
```

## Automation commands

| Group | Commands |
| --- | --- |
| Interaction | `click`, `fill`, `setValue`, `submit`, `highlight`, `scrollTo` |
| Navigation | `navigate`, `reload`, `back`, `openTab`, `closeTab`, `activateTab`, `listTabs` |
| Reading | `getPageContent`, `getDom`, `querySelectorAll`, `waitForSelector`, `screenshot` |
| Misc | `evaluate`, `log`, `clearEvents` |

Mutating commands — `click`, `fill`, `setValue`, `submit`, `navigate`,
`reload`, `back`, `openTab`, `closeTab`, `evaluate` — go through the approval
queue while **Require approval** is on. `evaluate` is treated as dangerous and
is off by default.

## HTTP control API

Useful for scripting the agent from CI or a terminal. All routes except
`/health` require `Authorization: Bearer <token>`.

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Liveness. No auth |
| `GET` | `/events` | Captured events. `?tabId=`, `?severity=`, `?limit=` |
| `GET` | `/stats` | Counts, connected clients, active provider |
| `GET` | `/clients` | Connected extension count |
| `GET` | `/results` | Recent command results |
| `DELETE` | `/events` | Clear the buffer |
| `POST` | `/analyze` | Analyse one event. Body `{ "eventId": "evt_..." }` |
| `POST` | `/command` | Dispatch a command. Body `{ "command", "params", "tabId", "timeoutMs" }` |

```bash
curl -H "Authorization: Bearer $ZES_AGENT_TOKEN" \
     http://127.0.0.1:5051/events?severity=critical

curl -X POST -H "Authorization: Bearer $ZES_AGENT_TOKEN" \
     -H 'Content-Type: application/json' \
     -d '{"command":"getPageContent"}' \
     http://127.0.0.1:5051/command
```

## How it works

Capture is split across three execution contexts, because no single one can
see everything:

- **MAIN world hook** (`zes-hook.content.ts`) runs at `document_start` so it
  wraps `console.*` before application code caches a reference to it, and can
  read the real `Error` objects behind exceptions and rejections. This world
  has no `chrome.*` access.
- **ISOLATED relay** (`zes-relay.content.ts`) receives those over
  `window.postMessage`, applies redaction and origin gating, then forwards to
  the background bridge. This is the only half that can talk to the extension.
- **DevTools page** adds failed network requests, which only the DevTools
  protocol exposes.

The background bridge owns the WebSocket, the event store, the approval queue
and command execution via `chrome.scripting.executeScript`. The socket
reconnects with exponential backoff, heartbeats every 25 s, and queues events
while the server is down so nothing is lost across a restart.

```
page (MAIN) ──postMessage──> relay (ISOLATED) ──┐
                                                 ├──> background bridge ──WS──> agent server ──> LLM
DevTools network ───────────────────────────────┘            │
                                                              └──> DevTools panel
```

## Security

- **Off by default.** Both an enable toggle and an explicit consent grant are
  required before anything is captured.
- **Loopback only.** The server refuses non-loopback connections on top of the
  bind address.
- **Token auth** on both WebSocket and HTTP, compared in constant time.
- **Secrets redacted** from URLs, headers and message bodies before they leave
  the browser.
- **Origin gating** — `chrome://`, extension pages and `about:` are blocked by
  default, and you can restrict to an allow list.
- **Approval gate** on anything that mutates the page.
- **Rate limits** per connection and globally, with a separate cap on LLM
  calls so a render loop can't run up a bill.
- **Nothing is written to disk** by the server. The buffer is in memory and
  dies with the process.

Do not set `ZES_HOST=0.0.0.0`. Captured console output and page content would
become readable by anything on your network.

## Development

```bash
npm install
npm run dev              # Chrome, hot reload
npm run dev:firefox
npm run compile          # typecheck
```

```bash
cd agent-server
npm run dev              # tsx watch
npm test                 # 85 tests
npm run typecheck
```

The agent module lives in:

```
src/libs/zes-agent/        core: types, severity, dedupe, redaction, socket, commands, bridge
src/components/ZesAgent/   DevTools panel UI
src/components/Frost/      glassmorphic design primitives
src/entries/zes-*.ts       content scripts
src/entries/devtools/      DevTools registration + network capture
src/entries/zes-panel/     panel shell
agent-server/              local server
```

## Troubleshooting

**No events appear.** Reload the page. The hook installs at `document_start`,
so it can't retroactively see errors from a load that already happened. Also
check the minimum severity — the default is `warning`, which hides
`console.log`.

**Panel says Offline.** Confirm the server is running and the token matches.
Tokens rotate on every start unless you set `ZES_AGENT_TOKEN`.

**Analyses are generic.** No LLM provider is configured, so the rule-based
fallback is answering. Set an API key or point `ZES_BASE_URL` at Ollama.

**Build fails with a V8 heap error.** The extension build is memory-hungry and
needs roughly 4 GB free. This affects the upstream project too, not just the
agent. Build one target at a time and raise the limit:

```bash
NODE_OPTIONS=--max-old-space-size=8192 npm run build:chrome
```

**Firefox shows no agent.** Expected — see below.

## Browser support

| Browser | Sidebar | Chat with webpage | Web UI | Browser Agent |
| --- | --- | --- | --- | --- |
| Chrome | ✅ | ✅ | ✅ | ✅ |
| Edge | ✅ | ✅ | ✅ | ✅ |
| Brave | ✅ | ✅ | ✅ | ✅ |
| Vivaldi | ✅ | ✅ | ✅ | ✅ |
| Firefox | ✅ | ✅ | ✅ | ❌ |
| LibreWolf | ✅ | ✅ | ✅ | ❌ |
| Zen | ✅ | ✅ | ✅ | ❌ |
| Opera | ❌ | ❌ | ✅ | ❌ |
| Arc | ❌ | ❌ | ✅ | ❌ |

The Firefox build is Manifest V2, which supports neither MAIN-world content
scripts nor `chrome.scripting` — the two things the agent is built on. Rather
than ship something that silently fails, the agent detects this and disables
itself, and the settings entry is hidden. Page Assist's own features are
unaffected.

## Credits and license

Built on [Page Assist](https://github.com/n4ze3m/page-assist) by
[n4ze3m](https://github.com/n4ze3m) — the sidebar, Web UI and local-model chat
are theirs. The Frost design system follows the
[ZES Dashboard](https://github.com/ZESCODE/Zes-Dashboard) spec.

MIT. See [PRIVACY.md](PRIVACY.md) for the privacy policy inherited from
upstream; the agent adds no telemetry of its own.
