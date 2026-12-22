(() => {
  if (window.__focusReadLoaded) return;
  window.__focusReadLoaded = true;

  const LEVEL_NAMES = ["Original", "Broad", "Focused", "Essentials"];
  const BLOCK_SELECTOR = "h1, h2, h3, h4, p, li, blockquote, pre";
  const SKIP_SECTION = /^(references|notes|external links|see also|further reading|citations|bibliography|sources|footnotes)$/i;
  const EXCLUDED_SELECTOR = "nav, header, footer, aside, form, script, style, noscript, svg, canvas, dialog, [aria-hidden='true'], [contenteditable='true'], [role='navigation'], [role='banner'], [role='contentinfo']";
  const STOP_WORDS = new Set("a an and are as at be been but by can could did do does for from had has have how if in into is it its may might more most must no not of on or our should so than that the their then there these they this those to under use used using very was we were what when where which while who will with would you your".split(" "));

  const state = {
    level: 0,
    busy: false,
    analysis: null,
    selections: null,
    signature: "",
    ui: null,
    mainVisible: false
  };

  if (document.body && document.body.innerText.replace(/\s/g, "").length >= 450) {
    createInterface();
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const relevant = ["openrouterModel", "openrouterApiKey"];
    if (!relevant.some((key) => key in changes)) return;
    removeHighlights();
    state.level = 0;
    state.analysis = null;
    state.selections = null;
    state.signature = "";
    updateInterface("Settings updated. Ready to analyse again.");
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type !== "FOCUSREAD_TRIGGER") return;
    if (!state.ui) createInterface();
    if (!state.ui) return;
    handleCycle();
  });

  function createInterface() {
    const host = document.createElement("div");
    host.id = "focusread-ui-host";
    // Closed so page scripts cannot reach the panel controls through host.shadowRoot.
    const shadow = host.attachShadow({ mode: "closed" });
    shadow.innerHTML = `
      <style>
        :host { all: initial; }
        * { box-sizing: border-box; }
        .panel {
          display: flex;
          align-items: center;
          gap: 8px;
          max-width: min(560px, calc(100vw - 32px));
          padding: 8px;
          border: 1px solid #c9c5bb;
          border-radius: 10px;
          background: #fcfbf8;
          color: #0f0f14;
          font: 500 14px/1.35 Arial, sans-serif;
          box-shadow: 0 4px 18px rgba(15, 15, 20, 0.16);
        }
        button {
          min-height: 40px;
          border: 1px solid #8b877e;
          border-radius: 7px;
          background: #fcfbf8;
          color: #0f0f14;
          font: 700 14px/1.2 Arial, sans-serif;
          cursor: pointer;
          transition: transform 150ms ease-out, background-color 150ms ease-out;
        }
        button:hover { background: #f0eee7; transform: translateY(-1px); }
        button:active { transform: translateY(0); }
        button:focus-visible { outline: 3px solid #ff5900; outline-offset: 3px; }
        button:disabled { cursor: wait; opacity: 0.68; transform: none; }
        .main {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 0 14px;
          border-color: #0f0f14;
          background: #0f0f14;
          color: #fcfbf8;
          white-space: nowrap;
        }
        .main:hover { background: #2b2b32; }
        .main svg { width: 18px; height: 18px; flex: none; }
        .utility { width: 40px; padding: 0; font-size: 20px; }
        .utility svg { width: 18px; height: 18px; vertical-align: middle; }
        .meta { min-width: 82px; padding: 0 4px; }
        .level { display: block; font-size: 12px; font-weight: 700; }
        .status { display: block; max-width: 180px; margin-top: 2px; color: #4b4b52; font-size: 11px; font-weight: 400; }
        .dots { display: inline-flex; gap: 4px; margin-left: 2px; vertical-align: middle; }
        .dot { width: 6px; height: 6px; border: 1px solid #0f0f14; border-radius: 50%; }
        .dot.active { background: #ff5900; }
        @media (max-width: 560px) {
          .panel { align-items: stretch; flex-wrap: wrap; }
          .main { flex: 1; justify-content: center; }
          .meta { order: 3; flex-basis: 100%; }
          .status { max-width: none; }
        }
        @media (prefers-reduced-motion: reduce) { button { transition: none; } }
        @media (forced-colors: active) {
          .panel, button, .main { border: 1px solid ButtonText; background: Canvas; color: CanvasText; }
          .dot.active { background: Highlight; }
        }
      </style>
      <section class="panel" aria-label="FocusRead summariser">
        <button class="main" type="button" data-main>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M4 19h7M13 5l6 6M9 7l8 8-4 4-8-8 4-4Z"/>
          </svg>
          <span data-label>Summarise</span>
        </button>
        <div class="meta">
          <span class="level" data-level>Original <span class="dots" aria-hidden="true"><i class="dot"></i><i class="dot"></i><i class="dot"></i></span></span>
          <span class="status" data-status role="status" aria-live="polite">Ready to read this page</span>
        </div>
        <button class="utility" type="button" data-settings aria-label="Open FocusRead settings">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1l2-1.5-2-3.4-2.4 1a7 7 0 0 0-1.7-1L14.5 3h-5l-.3 2.6a7 7 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.5a7 7 0 0 0 0 2l-2 1.5 2 3.4 2.4-1a7 7 0 0 0 1.7 1l.3 2.6h5l.3-2.6a7 7 0 0 0 1.7-1l2.4 1 2-3.4-2-1.5a7 7 0 0 0 .1-1Z"/></svg>
        </button>
        <button class="utility" type="button" data-dismiss aria-label="Close FocusRead and restore original text">×</button>
      </section>`;

    document.documentElement.appendChild(host);
    state.ui = {
      host,
      main: shadow.querySelector("[data-main]"),
      label: shadow.querySelector("[data-label]"),
      level: shadow.querySelector("[data-level]"),
      status: shadow.querySelector("[data-status]"),
      dots: [...shadow.querySelectorAll(".dot")]
    };

    // Only real user clicks may start an analysis: a page script calling .click() or
    // dispatchEvent() would otherwise send page text to OpenRouter on the user's key.
    state.ui.main.addEventListener("click", (event) => {
      if (!event.isTrusted) return;
      if (!state.mainVisible) {
        updateInterface("Something on this page is covering FocusRead, so that click was ignored.");
        return;
      }
      handleCycle();
    });

    // Clickjacking guard: a page could lay a see-through decoy (pointer-events: none)
    // over the panel so the reader presses Summarise without meaning to. Chrome's
    // IntersectionObserver v2 reports whether the button is really unobscured.
    // Where that API is missing (non-Chromium, jsdom) clicks are allowed as before.
    const canTrackVisibility = typeof IntersectionObserver === "function"
      && typeof IntersectionObserverEntry === "function"
      && "isVisible" in IntersectionObserverEntry.prototype;
    state.mainVisible = !canTrackVisibility;
    if (canTrackVisibility) {
      new IntersectionObserver((entries) => {
        for (const entry of entries) state.mainVisible = entry.isVisible;
      }, { trackVisibility: true, delay: 100, threshold: [0, 1] }).observe(state.ui.main);
    }
    shadow.querySelector("[data-settings]").addEventListener("click", async (event) => {
      if (!event.isTrusted) return;
      await chrome.runtime.openOptionsPage();
    });
    shadow.querySelector("[data-dismiss]").addEventListener("click", (event) => {
      if (!event.isTrusted) return;
      removeHighlights();
      host.remove();
      state.level = 0;
      state.analysis = null;
      state.selections = null;
    });
  }

  async function handleCycle() {
    if (state.busy) return;

    if (state.level === 3) {
      removeHighlights();
      state.level = 0;
      updateInterface("Original restored. Click to summarise again.");
      return;
    }

    state.busy = true;
    updateInterface(state.analysis ? "Applying the next filter…" : "Reading and ranking the page…");

    try {
      if (!state.analysis) {
        const analysis = extractDocument();
        if (analysis.sentences.length < 2 || analysis.sections.length === 0) {
          throw new Error("FocusRead could not find enough readable article text on this page.");
        }
        updateInterface(`Analysing ${analysis.sections.length} sections…`);
        const response = await chrome.runtime.sendMessage({
          type: "FOCUSREAD_SUMMARISE",
          payload: {
            title: analysis.title,
            sentences: analysis.sentences.map(({ id, text, localScore }) => ({ id, text, localScore })),
            sections: analysis.sections
          }
        });
        if (!response?.ok) throw new Error(response?.error || "The model could not summarise this page.");
        state.analysis = analysis;
        state.selections = response.selections;
        state.signature = analysis.signature;
      }

      const nextLevel = state.level + 1;
      if (state.level > 0) removeHighlights();
      const fresh = extractDocument();
      if (fresh.signature !== state.signature) {
        removeHighlights();
        state.level = 0;
        state.analysis = null;
        state.selections = null;
        state.signature = "";
        throw new Error("The page changed. Click once more to analyse the updated text.");
      }

      if (nextLevel === 3) {
        const keywords = state.selections.level3 || [];
        applyKeywords(keywords, nextLevel, fresh);
        state.level = nextLevel;
        updateInterface(`${keywords.length} key terms underlined.`);
      } else {
        const selectedIds = state.selections[`level${nextLevel}`] || [];
        await applyHighlights(selectedIds, nextLevel, fresh.sentences);
        state.level = nextLevel;
        updateInterface(`${selectedIds.length} passages underlined.`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "The summary could not be created.";
      chrome.runtime
        .sendMessage({
          type: "FOCUSREAD_LOG",
          level: "error",
          event: "content_error",
          detail: {
            message,
            level: state.level,
            url: String(location.href).slice(0, 300)
          }
        })
        .catch(() => {});
      updateInterface(message);
    } finally {
      state.busy = false;
      updateInterface();
    }
  }

  function updateInterface(message) {
    if (!state.ui) return;
    const labels = ["Summarise", "Summarise more", "Distil further", "Restore original"];
    state.ui.label.textContent = state.busy ? "Working…" : labels[state.level];
    state.ui.main.disabled = state.busy;
    state.ui.main.setAttribute("aria-label", state.busy ? "FocusRead is working" : `${labels[state.level]}. Current filter: ${LEVEL_NAMES[state.level]}.`);
    state.ui.level.firstChild.textContent = `${LEVEL_NAMES[state.level]} `;
    state.ui.dots.forEach((dot, index) => dot.classList.toggle("active", index < state.level));
    if (message) state.ui.status.textContent = message;
  }

  function extractDocument() {
    const root = findMainRoot();
    const blocks = [...root.querySelectorAll(BLOCK_SELECTOR)].filter((element) => {
      if (element.closest(EXCLUDED_SELECTOR) || element.closest("#focusread-ui-host")) return false;
      return element.getClientRects().length > 0;
    });

    const blockSet = new Set(blocks);
    const uniqueBlocks = blocks.filter((element) => {
      let parent = element.parentElement;
      while (parent && parent !== root) {
        if (blockSet.has(parent)) return false;
        parent = parent.parentElement;
      }
      return true;
    });

    const sentences = [];
    const sections = [];
    let currentSection = null;
    let skipLevel = null;

    for (const block of uniqueBlocks) {
      if (/^H[1-4]$/.test(block.tagName)) {
        const heading = (block.textContent || "").replace(/\s+/g, " ").trim();
        const level = Number(block.tagName[1]);
        if (skipLevel !== null && level <= skipLevel) skipLevel = null;
        if (skipLevel === null && SKIP_SECTION.test(heading)) skipLevel = level;
        currentSection = { heading, paragraphs: [], skipped: skipLevel !== null };
        sections.push(currentSection);
        continue;
      }

      if (!currentSection) {
        currentSection = { heading: "", paragraphs: [], skipped: false };
        sections.push(currentSection);
      }
      if (currentSection.skipped) continue;

      const blockSentences = sentencesFromBlock(block, sentences.length);
      if (blockSentences.length === 0) continue;

      currentSection.paragraphs.push(blockSentences.map((sentence) => sentence.id));
      sentences.push(...blockSentences);
      if (sentences.length >= 800) break;
    }

    scoreSentences(sentences);

    return {
      title: document.title,
      sentences,
      sections: sections.filter((section) => section.paragraphs.length > 0),
      signature: sentences.map((sentence) => `${sentence.id}:${sentence.text}`).join("|")
    };
  }

  function findMainRoot() {
    const candidates = [...document.querySelectorAll("main, article, [role='main']")]
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => ({ element, length: element.innerText.length }))
      .filter((candidate) => candidate.length > 350)
      .sort((a, b) => b.length - a.length);
    return candidates[0]?.element || document.body;
  }

  function sentencesFromBlock(block, startingId) {
    const textNodes = [];
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.parentElement || node.parentElement.closest(EXCLUDED_SELECTOR)) return NodeFilter.FILTER_REJECT;
        if (!node.data.trim()) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let node;
    while ((node = walker.nextNode())) textNodes.push(node);
    if (textNodes.length === 0) return [];

    let text = "";
    const characterMap = [];
    for (const textNode of textNodes) {
      for (let offset = 0; offset < textNode.data.length; offset += 1) {
        const character = textNode.data[offset];
        if (/\s/.test(character)) {
          if (text.endsWith(" ")) continue;
          text += " ";
        } else {
          text += character;
        }
        characterMap.push({ node: textNode, offset });
      }
    }

    const segments = segmentSentences(text);
    const results = [];
    for (const segment of segments) {
      let start = segment.index;
      let end = segment.index + segment.text.length;
      while (start < end && /\s/.test(text[start])) start += 1;
      while (end > start && /\s/.test(text[end - 1])) end -= 1;
      const sentenceText = text.slice(start, end).trim();
      const wordCount = sentenceText.split(/\s+/).filter(Boolean).length;
      const isHeading = /^H[1-4]$/.test(block.tagName);
      if (sentenceText.length < (isHeading ? 8 : 24) || wordCount < (isHeading ? 2 : 4)) continue;
      if (start >= end || !characterMap[start] || !characterMap[end - 1]) continue;

      const parts = [];
      for (let index = start; index < end; index += 1) {
        const mapped = characterMap[index];
        const previous = parts[parts.length - 1];
        if (previous?.node === mapped.node) {
          previous.end = mapped.offset + 1;
        } else {
          parts.push({ node: mapped.node, start: mapped.offset, end: mapped.offset + 1 });
        }
      }

      results.push({
        id: startingId + results.length,
        text: sentenceText,
        parts,
        tagName: block.tagName,
        localScore: 0
      });
    }
    return results;
  }

  function segmentSentences(text) {
    let segments;
    if (typeof Intl.Segmenter === "function") {
      const segmenter = new Intl.Segmenter(document.documentElement.lang || "en", { granularity: "sentence" });
      segments = [...segmenter.segment(text)].map((item) => ({ index: item.index, text: item.segment }));
    } else {
      segments = [];
      const pattern = /[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g;
      let match;
      while ((match = pattern.exec(text))) segments.push({ index: match.index, text: match[0] });
    }
    return mergeAbbreviations(segments);
  }

  function mergeAbbreviations(segments) {
    const abbreviationEnd = /(?:\b[A-Z]|U\.S|U\.K|U\.N|Co|Inc|Ltd|Corp|Jr|Sr|Mr|Mrs|Ms|Dr|Prof|St|vs|v|No|Vol|Fig|etc)\.\s*$/;
    const merged = [];
    let pending = null;
    for (const segment of segments) {
      pending = pending
        ? { index: pending.index, text: pending.text + segment.text }
        : { index: segment.index, text: segment.text };
      if (abbreviationEnd.test(pending.text.trimEnd())) continue;
      merged.push(pending);
      pending = null;
    }
    if (pending) merged.push(pending);
    return merged;
  }

  function scoreSentences(sentences) {
    const frequencies = new Map();
    const tokenised = sentences.map((sentence) => {
      const words = (sentence.text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
        .filter((word) => word.length > 2 && !STOP_WORDS.has(word));
      const unique = new Set(words);
      for (const word of unique) frequencies.set(word, (frequencies.get(word) || 0) + 1);
      return words;
    });
    const maximum = Math.max(1, ...frequencies.values());

    sentences.forEach((sentence, index) => {
      const words = tokenised[index];
      const frequencyScore = words.reduce((total, word) => total + (frequencies.get(word) || 0) / maximum, 0);
      const normalised = frequencyScore / Math.sqrt(words.length + 1);
      const headingBoost = /^H[1-4]$/.test(sentence.tagName) ? 1.2 : 0;
      const positionBoost = index < 3 ? 0.5 : index >= sentences.length - 2 ? 0.2 : 0;
      sentence.localScore = Number((normalised + headingBoost + positionBoost).toFixed(4));
    });
  }

  async function applyKeywords(keywords, level, analysis) {
    removeHighlights();
    const terms = (Array.isArray(keywords) ? keywords : [])
      .map((keyword) => String(keyword).trim())
      .filter((keyword) => keyword.length > 0)
      .sort((a, b) => b.length - a.length);
    if (terms.length === 0) return;

    const pattern = new RegExp(`(${terms.map(buildKeywordPattern).join("|")})`, "gi");
    const root = findMainRoot();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.parentElement || node.parentElement.closest(EXCLUDED_SELECTOR)) return NodeFilter.FILTER_REJECT;
        if (node.parentElement.closest("[data-focusread-highlight='true']")) return NodeFilter.FILTER_REJECT;
        if (!node.data.trim()) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    const nodes = [];
    let node;
    while ((node = walker.nextNode())) nodes.push(node);

    for (let index = 0; index < nodes.length; index += 30) {
      const batch = nodes.slice(index, index + 30);
      await new Promise((resolve) => requestAnimationFrame(() => {
        for (const textNode of batch) wrapKeywords(textNode, pattern, level);
        resolve();
      }));
      await yieldToBrowser();
    }
  }

  function buildKeywordPattern(keyword) {
    return keyword
      .split(/\s+/)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("\\s+");
  }

  function wrapKeywords(textNode, pattern, level) {
    if (!textNode.isConnected) return;
    const text = textNode.data;
    pattern.lastIndex = 0;

    const ranges = [];
    let match;
    while ((match = pattern.exec(text)) !== null) {
      if (match[0].length === 0) break;
      const start = match.index;
      const end = start + match[0].length;
      const before = start > 0 ? text[start - 1] : "";
      const after = end < text.length ? text[end] : "";
      if (/[\p{L}\p{N}]/u.test(before) || /[\p{L}\p{N}]/u.test(after)) continue;
      ranges.push({ start, end });
    }
    if (ranges.length === 0) return;

    ranges.sort((a, b) => a.start - b.start);
    const merged = [];
    for (const range of ranges) {
      const last = merged[merged.length - 1];
      if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
      else merged.push({ ...range });
    }

    const fragment = document.createDocumentFragment();
    let position = 0;
    for (const range of merged) {
      if (range.start > position) fragment.appendChild(document.createTextNode(text.slice(position, range.start)));
      const span = document.createElement("span");
      span.className = `focusread-highlight focusread-level-${level}`;
      span.dataset.focusreadHighlight = "true";
      span.dataset.focusreadKeyword = "true";
      span.textContent = text.slice(range.start, range.end);
      fragment.appendChild(span);
      position = range.end;
    }
    if (position < text.length) fragment.appendChild(document.createTextNode(text.slice(position)));
    if (textNode.parentNode) textNode.parentNode.replaceChild(fragment, textNode);
  }

  async function applyHighlights(ids, level, sentences) {
    removeHighlights();
    const selected = new Set(ids);
    const rangesByNode = new Map();

    for (const sentence of sentences) {
      if (!selected.has(sentence.id)) continue;
      for (const part of sentence.parts) {
        if (!rangesByNode.has(part.node)) rangesByNode.set(part.node, []);
        rangesByNode.get(part.node).push({ start: part.start, end: part.end, id: sentence.id });
      }
    }

    const entries = [...rangesByNode.entries()];
    for (let index = 0; index < entries.length; index += 20) {
      const batch = entries.slice(index, index + 20);
      await new Promise((resolve) => requestAnimationFrame(() => {
        for (const [node, ranges] of batch) wrapNodeRanges(node, ranges, level);
        resolve();
      }));
      await yieldToBrowser();
    }
  }

  function wrapNodeRanges(node, ranges, level) {
    if (!node?.isConnected || node.nodeType !== Node.TEXT_NODE) return;

    const text = node.data;
    const ordered = [...ranges].sort((a, b) => a.start - b.start);
    const fragment = document.createDocumentFragment();
    let position = 0;

    for (const range of ordered) {
      const start = Math.max(position, Math.min(text.length, range.start));
      const end = Math.max(start, Math.min(text.length, range.end));
      if (end <= position) continue;

      if (start > position) {
        fragment.appendChild(document.createTextNode(text.slice(position, start)));
      }

      const span = document.createElement("span");
      span.className = `focusread-highlight focusread-level-${level}`;
      span.dataset.focusreadHighlight = "true";
      span.dataset.focusreadId = String(range.id);
      span.textContent = text.slice(start, end);
      fragment.appendChild(span);

      position = end;
    }

    if (position < text.length) {
      fragment.appendChild(document.createTextNode(text.slice(position)));
    }

    if (node.parentNode) node.parentNode.replaceChild(fragment, node);
  }

  function removeHighlights() {
    const highlights = [...document.querySelectorAll("[data-focusread-highlight='true']")];
    const parents = new Set();
    for (const highlight of highlights) {
      const parent = highlight.parentNode;
      if (!parent) continue;
      parents.add(parent);
      parent.replaceChild(document.createTextNode(highlight.textContent || ""), highlight);
    }
    for (const parent of parents) parent.normalize();
  }

  async function yieldToBrowser() {
    if (globalThis.scheduler?.yield) {
      await globalThis.scheduler.yield();
    } else {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
})();
