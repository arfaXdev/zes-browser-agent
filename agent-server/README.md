# ZES Agent Server

The local half of the ZES Browser Agent. The extension captures console errors,
uncaught exceptions, unhandled rejections and failed network requests in the
page, then streams them here over a loopback WebSocket. This server buffers
them, optionally sends them to an LLM for diagnosis, and can push automation
commands back to the browser.

Nothing leaves your machine unless you configure an LLM provider.

## Quick start

```bash
cd agent-server
npm install
npm start
```

```
  ZES Agent Server
  websocket  ws://127.0.0.1:5051
  http api   http://127.0.0.1:5051/health
  provider   heuristic · rules-v1  (no LLM configured)
  token      3f9c1d0a8b7e6f5a4c3b2d1e0f9a8b7c
             paste this into the extension's Agent settings
             set ZES_AGENT_TOKEN to keep it stable across restarts
```

Copy the token into the extension's **Agent** settings, enable the agent, and
open the **ZES Agent** panel in DevTools.

With no API key configured the server still works: a rule-based provider
triages the common front-end failures (null property access, `is not a
function`, chunk load errors, hydration mismatches, CSP blocks, HTTP status
codes) so the panel is useful before you spend a cent.

## Configuration

All configuration is environment variables; see `.env.example`. Flags override
them.

| Variable | Default | Purpose |
| --- | --- | --- |
| `ZES_HOST` | `127.0.0.1` | Bind address. Keep it on loopback. |
| `ZES_PORT` | `5051` | Port for both WebSocket and HTTP. |
| `ZES_AGENT_TOKEN` | *generated* | Shared secret the extension must present. |
| `ZES_DISABLE_AUTH` | `0` | Run with no token (dev only). |
| `ZES_PROVIDER` | inferred | `none`, `anthropic`, `openai`, `codex`, `ollama`. |
| `ZES_MODEL` | per provider | Model id override. |
| `ZES_API_KEY` | — | Generic key; beats `ANTHROPIC_API_KEY` / `OPENAI_API_KEY`. |
| `ZES_BASE_URL` | — | Gateway or Ollama base URL. |
| `ZES_AUTO_ANALYZE` | `0` | Analyse critical events on arrival. |
| `ZES_ANALYSIS_RATE_LIMIT` | `10` | Analyses per minute. |
| `ZES_MESSAGE_RATE_LIMIT` | `600` | Inbound messages per minute, per connection. |
| `ZES_BUFFER_SIZE` | `1000` | Events retained in memory. |
| `ZES_VERBOSE` | `0` | Log every registration and event. |

The provider is inferred from whichever key it finds — `ANTHROPIC_API_KEY`,
then `OPENAI_API_KEY`, then `OLLAMA_HOST`. If the chosen provider turns out to
have no credentials, the server quietly falls back to the rule-based one rather
than failing to start.

```bash
ANTHROPIC_API_KEY=sk-ant-... npm start          # Claude
OPENAI_API_KEY=sk-... ZES_MODEL=gpt-4o npm start # OpenAI
ZES_PROVIDER=ollama ZES_MODEL=llama3.1 npm start # fully local
```

## HTTP control API

Loopback only, `Bearer` token on everything except `/health`. Useful for
scripting the agent from your own tooling.

| Route | Purpose |
| --- | --- |
| `GET /health` | Liveness, provider, whether auth is on. Unauthenticated. |
| `GET /events?tabId=&severity=&limit=` | Recent events plus counters. |
| `GET /stats` | Counters and connected clients. |
| `GET /clients` | Connected extensions. |
| `GET /results` | Recent command results. |
| `DELETE /events` | Clear the buffer. |
| `POST /analyze` | `{ "eventId": "..." }` → analysis for a buffered event. |
| `POST /command` | `{ "command": "click", "params": {...}, "tabId": 7 }` |

```bash
curl -H "Authorization: Bearer $ZES_AGENT_TOKEN" \
  http://127.0.0.1:5051/events?severity=critical

curl -X POST -H "Authorization: Bearer $ZES_AGENT_TOKEN" \
  -d '{"command":"click","params":{"selector":"#submit"}}' \
  http://127.0.0.1:5051/command
```

`POST /command` blocks until the extension answers, so its response carries the
real result. If the user has approval-gating enabled it will only resolve once
they approve; the default 30 s timeout is adjustable per call with `timeoutMs`.

## Protocol

`src/protocol.ts` mirrors the extension's `src/libs/zes-agent/types.ts`.
**Change one and you must change the other**, bumping `ZES_PROTOCOL_VERSION` on
both sides.

Extension → server: `register`, `events`, `command.result`,
`analysis.request`, `pong`.
Server → extension: `registered`, `command`, `analysis`, `ping`, `error`.

Every frame carries an envelope of `{ v, id, ts }`. Unauthenticated clients get
10 seconds to `register` before being disconnected.

## Security posture

- Binds to loopback, and additionally rejects any socket whose remote address
  isn't `127.0.0.0/8` or `::1`.
- Token auth is on by default; a token is generated if you don't supply one.
- Tokens are compared in constant time.
- Per-connection message rate limiting, plus a separate cap on LLM analyses so
  a runaway error loop can't run up an API bill.
- 2 MB cap on WebSocket frames and HTTP bodies.
- Nothing is written to disk. The buffer is in memory and dies with the
  process.
- Mutating commands still go through the extension's own consent and approval
  gates — this server cannot bypass them.

## Development

```bash
npm run dev        # tsx watch
npm test           # vitest, 85 tests
npm run test:watch
npm run typecheck  # strict
npm run build      # -> dist/
npm run serve      # run the build
```

The test suite covers the wire protocol, rate limiter, event store, prompt
building and JSON salvaging, the heuristic rules, config inference, and an
end-to-end WebSocket + HTTP pass against a real server on an ephemeral port.
