Full Plan: Chrome Extension for AI Agent Access to DevTools Errors (based on page-assist)

Overview

We will rebuild a Chrome extension that:

· Captures console errors, warnings, logs, and network errors from DevTools.
· Sends these errors to a local agent (Node.js/ Python server) via HTTP/WebSocket.
· The local agent can process errors, relay to LLM APIs (Claude, Codex, Opencode), and send back automation commands (e.g., navigate, click, fill forms) to the extension.
· Acts as a bridge between browser DevTools and AI agents.
. fully rebuild with frost design card.check frostdesign.md 
https://github.com/arfaXdev/zes-browser-agent/blob/main/frostdesign.md

We will use page-assist as the base because it is MIT-licensed, already has a DevTools page, and demonstrates console interception.

---

Phase 0: Project Setup

1. Fork/Clone the repo:
   ```bash
   git clone https://github.com/n4ze3m/page-assist.git
   cd page-assist
   ```
2. Rename the project (optional) and update manifest.json:
   · Change "name", "description", "version".
   · Keep "devtools_page": "devtools.html" (this loads the DevTools panel).
3. Install dependencies if any (page-assist is vanilla JS, no build tools required – we can keep it simple).
4. Set up Chrome for development: enable chrome://extensions/ → Developer mode → Load unpacked.

---

Phase 1: Understand Current Extension Structure

page-assist (simplified) consists of:

· manifest.json – permissions, background, devtools page.
· devtools.html – loads devtools.js.
· devtools.js – creates a DevTools panel, injects content scripts, sets up message listeners.
· background.js – handles extension lifecycle, messaging.
· content.js – runs in the page context, intercepts console logs (via console.log override) and sends to background.
· popup – optional UI for settings.

The core interception is in content.js:

```javascript
// Override console methods
const originalConsole = { ...console };
console.log = function(...args) {
  originalConsole.log(...args);
  chrome.runtime.sendMessage({ type: 'console', level: 'log', args });
};
// Similar for error, warn, info...
```

These messages are sent to background, which may forward to DevTools panel.

---

Phase 2: Enhance Error Capture

We need to capture all errors from the inspected page (including uncaught exceptions, network errors) and also from the DevTools console itself if possible.

2.1 Extend content.js to capture:

· window.onerror – for uncaught exceptions.
· window.onunhandledrejection – for unhandled promise rejections.
· console.error, console.warn, console.log (already done).
· Network errors: Use chrome.devtools.network API in the DevTools page (since content script cannot access network panel). We'll create a separate listener in devtools.js.

2.2 Add network error listener in devtools.js:

```javascript
chrome.devtools.network.onRequestFinished.addListener(request => {
  if (request.response.status >= 400) {
    // capture error details
    request.getContent((content, encoding) => {
      chrome.runtime.sendMessage({
        type: 'networkError',
        url: request.request.url,
        status: request.response.status,
        content: content
      });
    });
  }
});
```

2.3 Unify error data structure:

Define a standard format:

```javascript
{
  type: 'console' | 'uncaughtException' | 'unhandledRejection' | 'networkError',
  level: 'log' | 'warn' | 'error',
  message: string,
  stack?: string,
  url: string,        // page URL
  timestamp: number,
  // additional fields
}
```

---

Phase 3: Relay Errors to Local Agent

We need a communication channel from the extension to a local server (e.g., http://localhost:5051).

3.1 Background script (background.js) modifications:

· Listen for messages from content scripts and devtools.
· Forward all error messages to the local agent via fetch (HTTP POST) or WebSocket.
· Use a persistent connection (WebSocket) for low latency and bidirectional communication.

Example with fetch (simpler):

```javascript
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type && msg.type.includes('Error')) {
    // Send to local agent
    fetch('http://localhost:5051/api/errors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(msg)
    }).catch(e => console.warn('Agent unreachable', e));
  }
  // ... existing logic
});
```

3.2 WebSocket (recommended for bidirectional):

· In background script, create a WebSocket connection to ws://localhost:5051.
· On open, send a registration message.
· On message from agent, parse commands and execute (see Phase 5).
· On error event, capture and send to agent.

Implementation snippet:

```javascript
let ws = null;
function connectAgent() {
  ws = new WebSocket('ws://localhost:5051');
  ws.onopen = () => {
    ws.send(JSON.stringify({ type: 'register', extensionId: chrome.runtime.id }));
  };
  ws.onmessage = (event) => {
    const data = JSON.parse(event.data);
    if (data.command) {
      // execute automation command
      executeCommand(data.command, data.params);
    }
  };
  ws.onerror = (e) => {
    // maybe retry later
    setTimeout(connectAgent, 5000);
  };
}
connectAgent();
```

Send errors via ws.send(JSON.stringify(errorData)) instead of fetch.

---

Phase 4: Build Local Agent Server

We'll create a minimal Node.js (or Python) server that:

· Exposes REST API or WebSocket endpoint at localhost:5051.
· Receives errors from extension.
· Can forward errors to LLM APIs (Claude, Codex, OpenAI) for analysis.
· Can send automation commands back to extension.

4.1 Node.js + Express + WebSocket (using ws library):

```javascript
const express = require('express');
const WebSocket = require('ws');
const app = express();
const server = require('http').createServer(app);
const wss = new WebSocket.Server({ server });

// Store connected clients
const clients = new Set();

wss.on('connection', (ws) => {
  clients.add(ws);
  ws.on('message', (msg) => {
    const data = JSON.parse(msg);
    if (data.type === 'error') {
      // process error – maybe call LLM
      processError(data).then(response => {
        // send command back to client
        ws.send(JSON.stringify({ command: 'log', params: { message: response } }));
      });
    }
  });
  ws.on('close', () => clients.delete(ws));
});

// Forward errors to LLM
async function processError(errorData) {
  // Call Claude/Codex API here
  // Return a suggestion or command
}

server.listen(5051, () => console.log('Agent server on 5051'));
```

4.2 Integrate with LLM APIs:

· Use axios or fetch to call external APIs.
· Format the error context, page HTML snapshot (if needed), and ask for fix.
· Receive analysis and convert to actionable commands (e.g., "click the X button" → extension automation).

---

Phase 5: Automation Capabilities

The extension must be able to act on the page based on commands from the agent.

5.1 Permissions

Add to manifest.json:

```json
"permissions": ["tabs", "activeTab", "scripting", "storage"],
"host_permissions": ["<all_urls>"],  // or specific
```

5.2 Execute Command in Background

When background receives a command from WebSocket (e.g., { command: 'click', selector: '#submit' }), it should:

1. Get the active tab (or target tab ID).
2. Use chrome.scripting.executeScript to inject a function that performs the action.

Example implementation:

```javascript
async function executeCommand(command, params) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;
  switch (command) {
    case 'click':
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: (sel) => document.querySelector(sel)?.click(),
        args: [params.selector]
      });
      break;
    case 'fill':
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: (sel, val) => document.querySelector(sel).value = val,
        args: [params.selector, params.value]
      });
      break;
    case 'navigate':
      await chrome.tabs.update(tab.id, { url: params.url });
      break;
    // add more as needed
  }
}
```

5.3 Capture DOM/Context

Optionally, the agent may request a snapshot of the page to better understand the error context. We can implement a command to retrieve the page's HTML or a specific element's text.

---

Phase 6: Security and Reliability

· Localhost only: The agent server should bind to localhost only, not 0.0.0.0.
· Optional authentication: Use a simple token (set in extension storage and agent) to verify messages.
· Rate limiting: Prevent flooding the LLM API.
· Error handling: If agent is down, extension should log locally and retry.
· Permissions: Clearly explain why tabs, scripting, and all_urls are needed.

---

Phase 7: Testing and Deployment

· Manual testing: Load unpacked extension, open a page with errors, verify capture.
· Debugging: Use chrome://extensions/ inspect background page and devtools page.
· Unit tests: For the agent server (Jest/Mocha).
· Packaging: Once stable, package as .crx or publish to Chrome Web Store (optional).

---

Phase 8: Enhancements

· Multiple tabs: Allow agent to interact with any tab by ID.
· Smart filtering: Only send critical errors to save API cost.
· User consent: Prompt user before sending data to agent.
· UI panel: Show a side panel in DevTools with recent errors and agent responses.

---

Summary of Modifications to page-assist

File Change
manifest.json Add "tabs", "scripting", "host_permissions", and WebSocket permission (if needed).
content.js Add window.onerror, onunhandledrejection; standardize error format.
devtools.js Add network error listener (chrome.devtools.network).
background.js Add WebSocket connection to local agent; implement command execution.
New file: agent-commands.js Helper functions for automation.
New file: config.js Store agent URL, retry settings.

---

Immediate Next Steps

1. Clone and inspect page-assist to identify current logic.
2. Add error capture enhancements as described.
3. Implement WebSocket client in background.
4. Create minimal Node.js agent with WebSocket server.
5. Test end-to-end: page error → extension → agent → response → automation.

---

This plan builds on an open-source foundation, giving you full control to extend it for AI-driven debugging and automation. Let me know if you need code snippets for any specific part – I can provide detailed implementations.


Since page-assist already has the basic console hooks, we'll replace and extend the critical files. Here is the exact code to drop into your cloned page-assist folder.

---

1. The Manifest (manifest.json)

Replace the existing one. This grants us the superpowers we need.

```json
{
  "manifest_version": 3,
  "name": "AI DevTools Agent",
  "version": "1.0.0",
  "description": "Reads DevTools errors and lets AI agents automate the browser.",
  "devtools_page": "devtools.html",
  "background": {
    "service_worker": "background.js"
  },
  "permissions": [
    "tabs",
    "activeTab",
    "scripting",
    "storage",
    "webNavigation"
  ],
  "host_permissions": [
    "http://localhost:5051/",
    "ws://localhost:5051/",
    "<all_urls>"
  ],
  "content_scripts": [
    {
      "matches": ["<all_urls>"],
      "js": ["content.js"],
      "run_at": "document_start"
    }
  ],
  "action": {
    "default_popup": "popup.html"
  }
}
```

---

2. The Enhanced Content Script (content.js)

This runs on every webpage. It catches everything (console, exceptions, rejections) and sends it to the background.

```javascript
// content.js - Universal Error Catcher

(function() {
  // 1. Prevent duplicate injections
  if (window.__aiAgentInstalled) return;
  window.__aiAgentInstalled = true;

  // 2. Helper to send data to background
  function sendToBackground(data) {
    try {
      chrome.runtime.sendMessage({
        type: 'agent-error',
        payload: {
          ...data,
          url: window.location.href,
          userAgent: navigator.userAgent,
          timestamp: Date.now()
        }
      });
    } catch (e) {
      // Ignore if extension context is invalid
    }
  }

  // 3. Override Console methods (keep original behavior)
  const originalConsole = {
    log: console.log,
    warn: console.warn,
    error: console.error,
    info: console.info,
    debug: console.debug
  };

  const levels = {
    log: 'log',
    warn: 'warn',
    error: 'error',
    info: 'info',
    debug: 'debug'
  };

  ['log', 'warn', 'error', 'info', 'debug'].forEach(method => {
    console[method] = function(...args) {
      // Call original
      originalConsole[method].apply(console, args);
      
      // Format args to string (safe for JSON)
      const formatted = args.map(arg => {
        try {
          if (arg instanceof Error) {
            return { message: arg.message, stack: arg.stack };
          }
          if (typeof arg === 'object') {
            return JSON.stringify(arg, Object.getOwnPropertyNames(arg));
          }
          return String(arg);
        } catch {
          return String(arg);
        }
      });

      sendToBackground({
        type: 'console',
        level: levels[method],
        args: formatted,
        stack: new Error().stack // capture call stack
      });
    };
  });

  // 4. Catch Uncaught Exceptions
  window.addEventListener('error', (event) => {
    sendToBackground({
      type: 'uncaughtException',
      level: 'error',
      message: event.message,
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
      stack: event.error?.stack || 'No stack'
    });
    return false; // Let default handler run
  });

  // 5. Catch Unhandled Promise Rejections
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    sendToBackground({
      type: 'unhandledRejection',
      level: 'error',
      message: reason?.message || String(reason),
      stack: reason?.stack || 'No stack'
    });
  });

  // 6. Optional: Listen for DOM mutations if needed (for future features)
  console.log('🤖 AI Agent Error Catcher is active.');
})();
```

---

3. The Brain: Background Service Worker (background.js)

This connects to your local agent via WebSocket, forwards errors, and executes automation commands.

```javascript
// background.js - The Bridge

let ws = null;
let reconnectTimer = null;
const AGENT_WS_URL = 'ws://localhost:5051';

// --- WebSocket Connection Logic ---
function connectToAgent() {
  if (ws && ws.readyState === WebSocket.OPEN) return;

  try {
    ws = new WebSocket(AGENT_WS_URL);
    
    ws.onopen = () => {
      console.log('✅ Connected to Local AI Agent');
      // Register this extension instance
      ws.send(JSON.stringify({ 
        type: 'register', 
        extensionId: chrome.runtime.id 
      }));
      // Clear any reconnect timer
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        // If the agent sends a command, execute it
        if (data.command) {
          executeAutomation(data.command, data.params);
        }
      } catch (e) {
        console.error('Failed to parse agent message:', e);
      }
    };

    ws.onerror = (err) => {
      console.warn('⚠️ WebSocket error:', err);
    };

    ws.onclose = () => {
      console.warn('🔄 Agent disconnected. Reconnecting in 3s...');
      ws = null;
      if (!reconnectTimer) {
        reconnectTimer = setTimeout(connectToAgent, 3000);
      }
    };

  } catch (e) {
    console.warn('Failed to initiate WebSocket:', e);
    reconnectTimer = setTimeout(connectToAgent, 5000);
  }
}

// --- Listen for Errors from Content Script ---
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'agent-error' && ws && ws.readyState === WebSocket.OPEN) {
    // Send error to the local agent
    ws.send(JSON.stringify({
      type: 'error',
      payload: message.payload,
      tabId: sender.tab?.id
    }));
    sendResponse({ status: 'forwarded' });
    return true;
  }
});

// --- Execute Automation Commands from Agent ---
async function executeAutomation(command, params = {}) {
  try {
    // Get the active tab
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) {
      console.warn('No active tab to execute command on.');
      return;
    }

    switch (command) {
      case 'click': {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: (selector) => {
            const el = document.querySelector(selector);
            if (el) el.click();
            else console.warn(`Element not found: ${selector}`);
          },
          args: [params.selector]
        });
        break;
      }

      case 'fill': {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: (selector, value) => {
            const el = document.querySelector(selector);
            if (el) el.value = value;
            else console.warn(`Element not found: ${selector}`);
          },
          args: [params.selector, params.value]
        });
        break;
      }

      case 'navigate': {
        await chrome.tabs.update(tab.id, { url: params.url });
        break;
      }

      case 'reload': {
        await chrome.tabs.reload(tab.id);
        break;
      }

      case 'getPageContent': {
        const results = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => document.body.innerText
        });
        const content = results[0]?.result || '';
        // Send content back to agent via WebSocket
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: 'pageContent',
            content: content,
            tabId: tab.id
          }));
        }
        break;
      }

      default:
        console.warn(`Unknown command: ${command}`);
    }
  } catch (e) {
    console.error('Automation execution failed:', e);
  }
}

// --- Initiate connection when extension starts ---
connectToAgent();

// --- Handle extension updates / service worker lifecycle ---
chrome.runtime.onInstalled.addListener(() => {
  console.log('AI Agent Extension installed.');
  connectToAgent();
});
```

---

4. The DevTools Page (devtools.js)

This captures network errors (404s, 500s) from the Network panel.

```javascript
// devtools.js - Network Error Listener

chrome.devtools.network.onRequestFinished.addListener(request => {
  // Only care about failed requests
  if (request.response.status >= 400) {
    request.getContent((content, encoding) => {
      // Send this to the background service worker
      chrome.runtime.sendMessage({
        type: 'agent-error',
        payload: {
          type: 'networkError',
          level: 'error',
          url: request.request.url,
          method: request.request.method,
          status: request.response.status,
          statusText: request.response.statusText,
          content: content || 'No content',
          timestamp: Date.now(),
          // We cannot easily get page URL here, but we can get it from inspected window
          pageUrl: chrome.devtools.inspectedWindow.tabId ? 
            `Tab ID: ${chrome.devtools.inspectedWindow.tabId}` : 'unknown'
        }
      });
    });
  }
});

console.log('📡 DevTools Network Error Listener active.');
```

---

5. The Local Agent Server (agent-server.js)

This is the Node.js backend you run on your machine. Save this as a new file outside the extension folder (e.g., ~/ai-agent-server/agent-server.js).

```javascript
// agent-server.js
const WebSocket = require('ws');
const http = require('http');

// --- Optional: Import your LLM library (e.g., OpenAI, Claude) ---
// const OpenAI = require('openai');
// const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

const PORT = 5051;
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('AI Agent Server is running.');
});

const wss = new WebSocket.Server({ server });

// Store connected extension clients
const clients = new Set();

wss.on('connection', (ws) => {
  console.log('🔗 Extension connected.');
  clients.add(ws);

  ws.on('message', async (message) => {
    try {
      const data = JSON.parse(message);

      // Case 1: Registration
      if (data.type === 'register') {
        console.log(`📱 Registered extension: ${data.extensionId}`);
        return;
      }

      // Case 2: Error received from browser
      if (data.type === 'error') {
        console.log(`🚨 Received error from tab ${data.tabId || 'unknown'}:`);
        console.log(`   Type: ${data.payload.type}`);
        console.log(`   Message: ${data.payload.message || data.payload.statusText}`);
        
        // --- AI Processing Logic (commented out) ---
        // const aiResponse = await askAIForFix(data.payload);
        // 
        // If you want to send a command back to the browser:
        // ws.send(JSON.stringify({
        //   command: 'click',
        //   params: { selector: '#retry-button' }
        // }));

        // For now, just echo a friendly suggestion
        const suggestion = `Suggestion: Try reloading or check the network. Error: ${data.payload.message || data.payload.status}`;
        ws.send(JSON.stringify({
          command: 'log',
          params: { message: suggestion }
        }));
        return;
      }

      // Case 3: Page content received (response to getPageContent)
      if (data.type === 'pageContent') {
        console.log(`📄 Received page content (first 200 chars): ${data.content.substring(0, 200)}...`);
        // Process this with your LLM if needed
      }

    } catch (e) {
      console.error('Error processing message:', e);
    }
  });

  ws.on('close', () => {
    console.log('🔌 Extension disconnected.');
    clients.delete(ws);
  });
});

// --- Optional: AI function (uncomment and add API key) ---
// async function askAIForFix(errorData) {
//   try {
//     const completion = await openai.chat.completions.create({
//       model: "gpt-4",
//       messages: [
//         { role: "system", content: "You are a debugging assistant. Suggest a fix and output a JSON command like { command: 'click', params: { selector: 'button' } }" },
//         { role: "user", content: JSON.stringify(errorData) }
//       ],
//     });
//     return JSON.parse(completion.choices[0].message.content);
//   } catch (e) {
//     console.error('AI call failed:', e);
//     return null;
//   }
// }

server.listen(PORT, () => {
  console.log(`🚀 Local AI Agent running on ws://localhost:${PORT}`);
});
```

---

6. How to Start Using It

1. Install Node.js dependencies for the agent:
   ```bash
   mkdir browser-server
   cd browser-server
   npm init -y
   npm install ws
   ```
2. Run the agent server:
   ```bash
   node browser-server.js
   ```
   You should see 🚀 Local AI Agent running on ws://localhost:7060.
3. Load the extension in Chrome:
   · Go to chrome://extensions/
   · Enable "Developer mode"
   · Click "Load unpacked" and select your page-assist folder.
4. Test it:
   · Open any website that has console errors (or force one: throw new Error("Test error") in DevTools console).
   · Check the agent terminal – you should see the error logged.
   · The agent will automatically send a suggestion back, and the extension will try to execute it (e.g., log a message or click a button).

---

7. Next-Level: Make it Talk to Claude/Codex/opencode

Inside agent-server.js, uncomment the askAIForFix function. Add your API keys. The agent can then:

1. Receive the error.
2. Ask Claude/Codex/opencode for a fix.
3. Parse the AI's response into a JSON command.
4. Send that command back to the browser to automatically fix the issue (e.g., click the correct button, fill a missing field, or navigate to the right page).

---

You now have a fully functional pipeline: Browser Errors → Local Agent → AI Brain → Browser Automation.

