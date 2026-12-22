import { fileURLToPath } from "node:url";
import { fetchHtml, extractSentences } from "./extract.mjs";
import {
  MODEL,
  validatePayload,
  planSections,
  buildSectionRequestBody,
  parseModelJson,
  normaliseSectionResult,
  mergeSelections
} from "../shared/select.mjs";

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const CONCURRENCY = 6;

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

async function callSection({ payload, section, model, apiKey }) {
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}`, "X-Title": "FocusRead validation" },
    body: JSON.stringify(buildSectionRequestBody(payload, section, model))
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`OpenRouter ${response.status}: ${text.slice(0, 300)}`);
  const data = JSON.parse(text);
  const content = data.choices?.[0]?.message?.content;
  const raw =
    typeof content === "string"
      ? content
      : Array.isArray(content)
        ? content.filter((part) => part.type === "text").map((part) => part.text).join("")
        : "";
  if (!raw) throw new Error("No usable text for a section");
  return normaliseSectionResult(parseModelJson(raw), payload, section);
}

export async function summarise({ url, model = MODEL, apiKey, html }) {
  if (!apiKey) throw new Error("Missing API key (set OPENROUTER_API_KEY).");

  const pageHtml = html ?? (await fetchHtml(url));
  const extracted = extractSentences(pageHtml, url);
  const payload = validatePayload({
    title: extracted.title,
    sentences: extracted.sentences.map(({ id, text, localScore }) => ({ id, text, localScore })),
    sections: extracted.sections
  });

  const sections = planSections(payload);
  const startedAt = Date.now();
  const results = await runWithConcurrency(sections, CONCURRENCY, (section) =>
    callSection({ payload, section, model, apiKey }).catch(() => null)
  );
  const successful = results.filter(Boolean);
  if (successful.length === 0) throw new Error("No section could be summarised.");

  const merged = mergeSelections(successful);
  return {
    model,
    url,
    title: payload.title,
    sentences: payload.sentences,
    payload,
    sections,
    selections: merged,
    ms: Date.now() - startedAt
  };
}

function main() {
  const url = process.argv.find((arg) => arg.startsWith("http")) || "https://en.wikipedia.org/wiki/The_New_York_Times";
  const model = (process.argv.find((arg) => arg.startsWith("--model=")) || `--model=${MODEL}`).split("=")[1];
  return summarise({ url, model, apiKey: process.env.OPENROUTER_API_KEY }).then((result) => {
    console.log(`model: ${result.model}  (${result.ms}ms)  sections: ${result.sections.length}`);
    console.log(
      `selected: L1=${result.selections.level1.length} L2=${result.selections.level2.length} keywords=${result.selections.level3.length}`
    );
    for (const section of result.selections.sections) {
      console.log(`\n## ${section.heading || "(no heading)"}  L1=${section.level1.length} L2=${section.level2.length}`);
      console.log(`   keywords: ${section.level3.join(", ")}`);
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`error: ${error.message}`);
    process.exit(1);
  });
}
