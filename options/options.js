const form = document.getElementById("settings-form");
const saveButton = document.getElementById("save-button");
const saveStatus = document.getElementById("save-status");
const openrouterKey = document.getElementById("openrouter-key");

const DIAG_KEY = "focusread_diag_log";
const logElement = document.getElementById("diagnostics-log");
const logStatus = document.getElementById("log-status");
const refreshButton = document.getElementById("refresh-log");
const copyButton = document.getElementById("copy-log");
const clearButton = document.getElementById("clear-log");

form.addEventListener("submit", saveSettings);
refreshButton.addEventListener("click", renderLog);
copyButton.addEventListener("click", copyLog);
clearButton.addEventListener("click", clearLog);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && DIAG_KEY in changes) renderLog();
});

await Promise.all([loadSettings(), renderLog()]);

async function loadSettings() {
  const settings = await chrome.storage.local.get({
    openrouterApiKey: ""
  });

  openrouterKey.value = settings.openrouterApiKey;
  await chrome.storage.local.remove("openrouterModel");
}

async function saveSettings(event) {
  event.preventDefault();
  if (!form.reportValidity()) return;

  saveButton.disabled = true;
  saveButton.textContent = "Saving…";
  saveStatus.textContent = "";

  try {
    await chrome.storage.local.set({
      openrouterApiKey: openrouterKey.value.trim()
    });
    await chrome.storage.local.remove("openrouterModel");
    saveStatus.textContent = "Settings saved. Open page filters will use OpenRouter.";
  } catch (error) {
    saveStatus.textContent = error instanceof Error ? error.message : "Settings could not be saved.";
  } finally {
    saveButton.disabled = false;
    saveButton.textContent = "Save settings";
  }
}

async function renderLog() {
  const stored = await chrome.storage.local.get(DIAG_KEY);
  const entries = Array.isArray(stored[DIAG_KEY]) ? stored[DIAG_KEY] : [];

  if (entries.length === 0) {
    logElement.textContent = "";
    logStatus.textContent = "No entries.";
    return;
  }

  logElement.textContent = entries
    .slice()
    .reverse()
    .map(formatEntry)
    .join("\n\n");
  logStatus.textContent = `${entries.length} ${entries.length === 1 ? "entry" : "entries"}.`;
}

function formatEntry(entry) {
  const timestamp = entry?.ts ? String(entry.ts).replace("T", " ").replace("Z", " UTC") : "(no time)";
  const level = String(entry?.level || "info").toUpperCase().padEnd(5);
  const event = String(entry?.event || "event");
  let detail = "";

  if (entry?.detail !== null && entry?.detail !== undefined) {
    try {
      detail = typeof entry.detail === "string" ? entry.detail : JSON.stringify(entry.detail, null, 2);
    } catch {
      detail = String(entry.detail);
    }
  }

  return `${timestamp}  ${level} ${event}${detail ? "\n" + detail : ""}`;
}

async function copyLog() {
  const text = logElement.textContent || "";
  if (!text) {
    logStatus.textContent = "Nothing to copy.";
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    logStatus.textContent = "Copied to clipboard.";
  } catch {
    logStatus.textContent = "Copy failed.";
  }
}

async function clearLog() {
  await chrome.storage.local.set({ [DIAG_KEY]: [] });
  logElement.textContent = "";
  logStatus.textContent = "Cleared.";
}
