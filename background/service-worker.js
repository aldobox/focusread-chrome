import {
  MODEL,
  validatePayload,
  planSections,
  buildSectionRequestBody,
  parseModelJson,
  normaliseSectionResult,
  mergeSelections
} from "../shared/select.mjs";

const DEFAULT_SETTINGS = {
  openrouterApiKey: ""
};

const DIAG_KEY = "focusread_diag_log";
const DIAG_LIMIT = 50;
const CONCURRENCY = 6;

async function log(level, event, detail) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    detail: detail === undefined ? null : safeDetail(detail)
  };

  try {
    if (level === "error") console.error(`[FocusRead] ${event}`, entry.detail);
    else console.log(`[FocusRead] ${event}`, entry.detail);
  } catch {}

  try {
    const stored = await chrome.storage.local.get(DIAG_KEY);
    const entries = Array.isArray(stored[DIAG_KEY]) ? stored[DIAG_KEY] : [];
    entries.push(entry);
    if (entries.length > DIAG_LIMIT) entries.splice(0, entries.length - DIAG_LIMIT);
    await chrome.storage.local.set({ [DIAG_KEY]: entries });
  } catch {}
}

function safeDetail(value, depth = 0) {
  if (depth > 4) return "[depth limit]";

  try {
    if (value instanceof Error) {
      return { name: value.name, message: value.message, stack: String(value.stack || "").slice(0, 600) };
    }
    if (Array.isArray(value)) return value.map((item) => safeDetail(item, depth + 1));
    if (value !== null && typeof value === "object") {
      const output = {};
      for (const [key, item] of Object.entries(value)) output[key] = safeDetail(item, depth + 1);
      return output;
    }
    return value;
  } catch {
    return String(value);
  }
}

function buildPreview(payload, merged) {
  const byId = payload.byId;
  const text = (id) => String(byId.get(id)?.text || "").replace(/\s+/g, " ").slice(0, 120);
  return merged.sections.map((section) => ({
    heading: section.heading,
    level1: section.level1.length,
    level2: section.level2.map((id) => `#${id} ${text(id)}`),
    keywords: section.keywords || section.level3 || []
  }));
}

chrome.action.onClicked.addListener(async () => {
  await chrome.runtime.openOptionsPage();
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "summarise-page") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "FOCUSREAD_TRIGGER" });
  } catch {
    // Content script unavailable on restricted pages; nothing to do.
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "FOCUSREAD_LOG") {
    log(message.level === "warn" ? "warn" : "error", message.event || "content_error", message.detail ?? null);
    sendResponse({ ok: true });
    return false;
  }

  if (message?.type !== "FOCUSREAD_SUMMARISE") return false;

  (async () => {
    const startedAt = Date.now();
    const model = MODEL;
    try {
      const settings = await getSettings();
      const payload = validatePayload(message.payload);
      const sections = planSections(payload);

      await log("info", "request_start", {
        model,
        sentences: payload.sentences.length,
        sections: sections.length,
        headings: sections.map((section) => section.heading).slice(0, 30),
        title: payload.title.slice(0, 120)
      });

      const results = await runWithConcurrency(sections, CONCURRENCY, async (section) => {
        try {
          return await requestSection(settings, payload, section, model);
        } catch (error) {
          await log("error", "section_error", { heading: section.heading, error });
          return null;
        }
      });

      const successful = results.filter(Boolean);
      if (successful.length === 0) {
        throw new Error("No section could be summarised. Check the API key and try again.");
      }

      const merged = mergeSelections(successful);

      await log("info", "request_success", {
        model,
        ms: Date.now() - startedAt,
        sections: `${successful.length}/${sections.length}`,
        selected: {
          level1: merged.level1.length,
          level2: merged.level2.length,
          keywords: merged.level3.length
        },
        preview: buildPreview(payload, merged)
      });

      sendResponse({ ok: true, selections: merged });
    } catch (error) {
      await log("error", "request_error", { model, ms: Date.now() - startedAt, error });
      sendResponse({ ok: false, error: friendlyError(error) });
    }
  })();

  return true;
});

async function runWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

async function getSettings() {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
  return { ...DEFAULT_SETTINGS, ...stored };
}

async function requestSection(settings, payload, section, model) {
  if (!settings.openrouterApiKey.trim()) {
    throw new Error("Add your OpenRouter API key in FocusRead settings before summarising.");
  }

  const response = await fetchWithTimeout(
    "https://openrouter.ai/api/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${settings.openrouterApiKey.trim()}`,
        "X-Title": "FocusRead Progressive Summariser"
      },
      body: JSON.stringify(buildSectionRequestBody(payload, section, model))
    },
    60000
  );

  const data = await readApiResponse(response, "OpenRouter");
  const content = data.choices?.[0]?.message?.content;
  let raw = "";
  if (typeof content === "string") raw = content;
  else if (Array.isArray(content)) {
    raw = content.filter((part) => part.type === "text" && typeof part.text === "string").map((part) => part.text).join("");
  }
  if (!raw) throw new Error("OpenRouter returned no usable text for a section.");

  const parsed = parseModelJson(raw);
  return normaliseSectionResult(parsed, payload, section);
}

async function fetchWithTimeout(url, options, milliseconds) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), milliseconds);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("The model took too long to respond. Try a shorter page or a faster model.");
    }
    throw new Error("OpenRouter could not be reached. Check your connection and try again.");
  } finally {
    clearTimeout(timer);
  }
}

async function readApiResponse(response, provider) {
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`${provider} returned an unreadable response.`);
  }

  if (!response.ok || data?.error) {
    const detail = data?.error?.message || data?.error || `${response.status} ${response.statusText}`;
    log("error", "openrouter_http_error", {
      provider,
      status: response.status,
      statusText: response.statusText,
      body: String(text).slice(0, 800)
    });
    if (response.status === 401 || response.status === 403) {
      throw new Error("OpenRouter rejected the API key. Check the key in FocusRead settings.");
    }
    if (response.status === 404) {
      throw new Error("OpenRouter could not find that model. Check the model name in settings.");
    }
    if (response.status === 429) {
      throw new Error(`${provider} rate limit reached. Wait briefly, then try again.`);
    }
    throw new Error(`${provider} error: ${String(detail).slice(0, 350)}`);
  }
  return data;
}

function friendlyError(error) {
  return error instanceof Error ? error.message : "The summary could not be created.";
}
