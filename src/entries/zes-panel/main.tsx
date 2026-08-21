import React from "react"
import ReactDOM from "react-dom/client"
import { AgentPanel } from "@/components/ZesAgent/AgentPanel"

/**
 * DevTools panel root.
 *
 * The panel is scoped to the tab DevTools is inspecting. When the file is
 * opened outside DevTools (e.g. as a standalone page for debugging) it falls
 * back to showing every tab's events.
 */
const inspectedTabId =
  typeof chrome !== "undefined" && chrome.devtools?.inspectedWindow?.tabId
    ? chrome.devtools.inspectedWindow.tabId
    : undefined

/**
 * DevTools panels don't inherit the browser theme class, so mirror the
 * DevTools theme onto <html> for Tailwind's `dark:` variants.
 */
const applyTheme = () => {
  const themeName = (chrome as any)?.devtools?.panels?.themeName
  const prefersDark =
    themeName === "dark" ||
    (themeName == null &&
      window.matchMedia?.("(prefers-color-scheme: dark)").matches)
  document.documentElement.classList.toggle("dark", !!prefersDark)
}

applyTheme()
window
  .matchMedia?.("(prefers-color-scheme: dark)")
  ?.addEventListener?.("change", applyTheme)

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AgentPanel tabId={inspectedTabId} />
  </React.StrictMode>
)
