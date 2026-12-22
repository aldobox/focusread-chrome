import { JSDOM } from "jsdom";

const BLOCK_SELECTOR = "h1, h2, h3, h4, p, li, blockquote, pre";
const SKIP_SECTION = /^(references|notes|external links|see also|further reading|citations|bibliography|sources|footnotes)$/i;
const EXCLUDED_SELECTOR =
  "nav, header, footer, aside, form, script, style, noscript, svg, canvas, dialog, [aria-hidden='true'], [contenteditable='true'], [role='navigation'], [role='banner'], [role='contentinfo']";
const STOP_WORDS = new Set(
  "a an and are as at be been but by can could did do does for from had has have how if in into is it its may might more most must no not of on or our should so than that the their then there these they this those to under use used using very was we were what when where which while who will with would you your".split(
    " "
  )
);

export async function fetchHtml(url) {
  const response = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (FocusRead validation harness)" } });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response.text();
}

export function extractSentences(html, url) {
  const dom = new JSDOM(html, { url });
  const { document } = dom.window;

  const root = findMainRoot(document);
  const blocks = [...root.querySelectorAll(BLOCK_SELECTOR)].filter(
    (element) => !element.closest(EXCLUDED_SELECTOR) && !element.closest("#focusread-ui-host")
  );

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

    const blockSentences = sentencesFromBlock(document, block, sentences.length);
    if (blockSentences.length === 0) continue;

    currentSection.paragraphs.push(blockSentences.map((sentence) => sentence.id));
    sentences.push(...blockSentences);
    if (sentences.length >= 800) break;
  }

  scoreSentences(sentences);

  return {
    title: document.title,
    sentences,
    sections: sections.filter((section) => section.paragraphs.length > 0)
  };
}

function findMainRoot(document) {
  const candidates = [...document.querySelectorAll("main, article, [role='main']")]
    .map((element) => ({ element, length: (element.textContent || "").length }))
    .filter((candidate) => candidate.length > 350)
    .sort((a, b) => b.length - a.length);
  return candidates[0]?.element || document.body;
}

function sentencesFromBlock(document, block, startingId) {
  const walker = document.createTreeWalker(block, 4, {
    acceptNode(node) {
      if (!node.parentElement || node.parentElement.closest(EXCLUDED_SELECTOR)) return 2;
      if (!node.data.trim()) return 2;
      return 1;
    }
  });

  let text = "";
  let node;
  while ((node = walker.nextNode())) {
    for (let offset = 0; offset < node.data.length; offset += 1) {
      const character = node.data[offset];
      if (/\s/.test(character)) {
        if (text.endsWith(" ")) continue;
        text += " ";
      } else {
        text += character;
      }
    }
  }

  const results = [];
  for (const segment of segmentSentences(text, document.documentElement.lang || "en")) {
    let start = segment.index;
    let end = segment.index + segment.text.length;
    while (start < end && /\s/.test(text[start])) start += 1;
    while (end > start && /\s/.test(text[end - 1])) end -= 1;
    const sentenceText = text.slice(start, end).trim();
    const wordCount = sentenceText.split(/\s+/).filter(Boolean).length;
    const isHeading = /^H[1-4]$/.test(block.tagName);
    if (sentenceText.length < (isHeading ? 8 : 24) || wordCount < (isHeading ? 2 : 4)) continue;
    results.push({ id: startingId + results.length, text: sentenceText, tagName: block.tagName, localScore: 0 });
  }
  return results;
}

function segmentSentences(text, lang) {
  let segments;
  if (typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter(lang, { granularity: "sentence" });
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
    const words = (sentence.text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(
      (word) => word.length > 2 && !STOP_WORDS.has(word)
    );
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
    const positionBoost = index < 3 ? 0.5 : 0;
    sentence.localScore = Number((normalised + headingBoost + positionBoost).toFixed(4));
  });
}
