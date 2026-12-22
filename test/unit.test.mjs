import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  MODEL,
  LIMITS,
  validatePayload,
  planSections,
  buildSectionPrompt,
  buildSectionRequestBody,
  parseModelJson,
  normaliseSectionResult,
  mergeSelections
} from "../shared/select.mjs";
import { extractSentences } from "./extract.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

test("manifest is MV3 and requests only the permissions it uses", () => {
  const manifest = JSON.parse(read("manifest.json"));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ["storage"]);
  assert.deepEqual(manifest.host_permissions, ["https://openrouter.ai/api/*"]);
  assert.deepEqual(manifest.background, {
    service_worker: "background/service-worker.js",
    type: "module"
  });

  const referenced = new Set([
    manifest.background.service_worker,
    manifest.options_page,
    ...manifest.content_scripts.flatMap((script) => [...script.js, ...script.css]),
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon)
  ]);
  for (const file of referenced) {
    assert.ok(fs.existsSync(path.join(root, file)), `missing manifest file: ${file}`);
    assert.ok(!path.isAbsolute(file) && !file.includes(".."), `manifest path must stay inside the extension: ${file}`);
  }

  for (const script of manifest.content_scripts) {
    assert.deepEqual(script.matches, ["http://*/*", "https://*/*"]);
  }
});

test("extension pages do not use inline scripts or eval", () => {
  for (const file of ["options/options.html", "options/options.js", "background/service-worker.js", "content/content.js"]) {
    const source = read(file);
    assert.ok(!/\beval\s*\(/.test(source), `${file} must not call eval`);
    assert.ok(!/new\s+Function\s*\(/.test(source), `${file} must not use Function`);
    assert.ok(!/https?:\/\/[^"'\s]+\/[^"'\s]*\.js\b/.test(source), `${file} must not load remote scripts`);
  }
  const html = read("options/options.html");
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), "options page must not contain inline scripts");
  assert.ok(!/\son[a-z]+\s*=/i.test(html), "options page must not contain inline event handlers");
});

test("options page documents the same model the extension uses", () => {
  assert.ok(read("options/options.html").includes(MODEL));
  assert.ok(read("README.md").includes(MODEL));
});

test("extraction finds article sections and skips chrome and reference sections", () => {
  const html = `<!doctype html><html lang="en"><head><title>Example Article</title></head><body>
    <nav>Navigation text that must never be extracted as article content.</nav>
    <main>
      <h1>Example heading for the article</h1>
      <p>The first paragraph contains enough meaningful words to become a readable sentence in the extraction output for this test.</p>
      <p>A second paragraph also contains enough meaningful words to become a readable sentence in the extraction output for this test.</p>
      <h2>Details</h2>
      <p>Another clear sentence explains the subject in plain language so that it is kept by the extractor without any special rules.</p>
      <h2>References</h2>
      <p>This reference entry should be excluded from the extracted sentences because reference sections are not article prose.</p>
    </main>
    <footer>Footer text that must never be extracted as article content.</footer>
  </body></html>`;
  const extracted = extractSentences(html, "https://example.test/article");
  assert.equal(extracted.title, "Example Article");
  assert.ok(extracted.sentences.length >= 3);
  assert.ok(extracted.sentences.every((sentence) => !/Navigation text|Footer text|reference entry/i.test(sentence.text)));
  assert.deepEqual(
    extracted.sections.map((section) => section.heading),
    ["Example heading for the article", "Details"]
  );
  const payload = validatePayload({
    title: extracted.title,
    sentences: extracted.sentences.map(({ id, text, localScore }) => ({ id, text, localScore })),
    sections: extracted.sections
  });
  assert.ok(payload.sentences.length >= 3);
  assert.equal(payload.sections.length, 2);
});

test("validatePayload rejects empty or malformed input", () => {
  assert.throws(() => validatePayload(null), /No readable sentences/);
  assert.throws(() => validatePayload({ sentences: [], sections: [] }), /No readable sentences/);
  assert.throws(
    () => validatePayload({ sentences: [{ id: "bad", text: "text" }], sections: [{ heading: "h", paragraphs: [[0]] }] }),
    /could not be prepared safely/
  );
  assert.throws(
    () => validatePayload({ sentences: [{ id: 0, text: "text" }], sections: [] }),
    /no readable sections/
  );
  assert.throws(
    () => validatePayload({ sentences: [{ id: 0, text: "text" }], sections: [{ heading: "h", paragraphs: [[999]] }] }),
    /no readable paragraphs/
  );
  assert.throws(
    () => validatePayload({ sentences: [{ id: 0, text: "text" }], sections: [{ heading: "h", paragraphs: [[]] }] }),
    /no readable paragraphs/
  );
});

test("planSections caps the number of API sections", () => {
  const sections = Array.from({ length: 100 }, (_, index) => ({
    index,
    heading: `Section ${index}`,
    paragraphs: [[index]]
  }));
  const planned = planSections({ sections });
  assert.ok(planned.length <= LIMITS.maxSections);
  const covered = planned.flatMap((section) => section.paragraphs.flat());
  assert.deepEqual(covered, Array.from({ length: 100 }, (_, index) => index));
});

test("prompt and request body use the strict JSON schema and fixed model", () => {
  const payload = validatePayload({
    title: "Title",
    sentences: [
      { id: 0, text: "First sentence." },
      { id: 1, text: "Second sentence." }
    ],
    sections: [{ index: 0, heading: "Heading", paragraphs: [[0, 1]] }]
  });
  const section = payload.sections[0];
  const prompt = buildSectionPrompt(payload, section);
  assert.match(prompt, /Page title: Title/);
  assert.match(prompt, /\[0\] First sentence\./);
  const body = buildSectionRequestBody(payload, section);
  assert.equal(body.model, MODEL);
  assert.equal(body.stream, false);
  assert.equal(body.temperature, 0.1);
  assert.equal(body.response_format.type, "json_schema");
  assert.equal(body.response_format.json_schema.strict, true);
  assert.equal(body.messages[0].role, "system");
  assert.ok(!JSON.stringify(body).includes("OPENROUTER_API_KEY"));
});

test("parseModelJson accepts fenced or noisy JSON and rejects unusable text", () => {
  assert.deepEqual(parseModelJson('```json\n{"level1":[1],"level2":[1],"level3":["term"]}\n```'), {
    level1: [1],
    level2: [1],
    level3: ["term"]
  });
  assert.deepEqual(parseModelJson('Result: {"level1":[],"level2":[],"level3":[]} done'), {
    level1: [],
    level2: [],
    level3: []
  });
  assert.throws(() => parseModelJson("no json here"), /did not return sentence selections/);
  assert.throws(() => parseModelJson("{ invalid json }"), /invalid JSON/);
});

test("normaliseSectionResult enforces section IDs, paragraph caps and keyword limits", () => {
  const payload = validatePayload({
    title: "Title",
    sentences: [
      { id: 0, text: "A", localScore: 0.1 },
      { id: 1, text: "B", localScore: 0.2 },
      { id: 2, text: "C", localScore: 0.3 },
      { id: 3, text: "D", localScore: 0.4 },
      { id: 4, text: "E", localScore: 0.5 },
      { id: 5, text: "F", localScore: 0.6 }
    ],
    sections: [{ index: 0, heading: "Heading", paragraphs: [[0, 1, 2], [3, 4, 5]] }]
  });
  const section = payload.sections[0];
  const parsed = {
    level1: [999, 0, 1, 2, 3, 4, 5],
    level2: [999, 5, 4, 3, 2],
    level3: ["alpha", "Alpha", "two words", "x".repeat(LIMITS.keywordMaxLength + 1), "beta"]
  };
  const result = normaliseSectionResult(parsed, payload, section);
  assert.ok(result.level1.every((id) => id >= 0 && id < 6));
  assert.ok(result.level2.every((id) => result.level1.includes(id)));
  assert.ok(result.level2.length <= LIMITS.perSectionLevel2);
  const perParagraph = new Map();
  for (const id of result.level1) {
    const paragraph = section.paragraphs.findIndex((ids) => ids.includes(id));
    perParagraph.set(paragraph, (perParagraph.get(paragraph) || 0) + 1);
  }
  for (const count of perParagraph.values()) assert.ok(count <= LIMITS.perParagraphLevel1);
  assert.deepEqual(result.level3, ["alpha", "two words", "beta"]);
});

test("mergeSelections deduplicates keywords case-insensitively and keeps level2 inside level1", () => {
  const merged = mergeSelections([
    { heading: "One", level1: [2, 1], level2: [2], level3: ["Key", "Term"] },
    { heading: "Two", level1: [3], level2: [99, 3], level3: ["term", "Other"] }
  ]);
  assert.deepEqual(merged.level1, [1, 2, 3]);
  assert.deepEqual(merged.level2, [2, 3]);
  assert.deepEqual(merged.level3, ["Key", "Term", "Other"]);
  assert.equal(merged.sections.length, 2);
});
