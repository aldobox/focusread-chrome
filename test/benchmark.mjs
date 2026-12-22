import { summarise } from "./summarise.mjs";
import { scoreSelection } from "./score.mjs";

const apiKey = process.env.OPENROUTER_API_KEY;
if (!apiKey) {
  console.error("error: OPENROUTER_API_KEY is not set");
  process.exit(1);
}

const URL = "https://en.wikipedia.org/wiki/The_New_York_Times";

const DEFAULT_MODELS = [
  "openai/gpt-4.1-mini",
  "openai/gpt-4.1",
  "openai/gpt-4o",
  "anthropic/claude-haiku-4.5"
];

const modelArg = process.argv.find((arg) => arg.startsWith("--models="));
const models = modelArg ? modelArg.split("=")[1].split(",") : DEFAULT_MODELS;

const html = await (await fetch(URL, { headers: { "User-Agent": "Mozilla/5.0 (FocusRead validation harness)" } })).text();

async function runModel(model) {
  const startedAt = Date.now();
  try {
    const result = await summarise({ url: URL, model, apiKey, html });
    const score = scoreSelection({ payload: result.payload, selections: result.selections });
    return { model, ok: true, score, ms: Date.now() - startedAt };
  } catch (error) {
    return { model, ok: false, error: error.message, ms: Date.now() - startedAt };
  }
}

console.log(`benchmarking ${models.length} models on per-section summarisation\n`);
const results = await Promise.all(models.map(runModel));

const ranked = [...results].sort((a, b) => {
  if (a.ok !== b.ok) return a.ok ? -1 : 1;
  if (!a.ok) return 0;
  if (a.score.pass !== b.score.pass) return a.score.pass ? -1 : 1;
  if (b.score.sectionCoverage !== a.score.sectionCoverage) return b.score.sectionCoverage - a.score.sectionCoverage;
  if (b.score.paragraphCoverage !== a.score.paragraphCoverage) return b.score.paragraphCoverage - a.score.paragraphCoverage;
  if (b.score.keywordAppearance !== a.score.keywordAppearance) return b.score.keywordAppearance - a.score.keywordAppearance;
  return a.score.sizes.level1 - b.score.sizes.level1;
});

for (const entry of ranked) {
  if (!entry.ok) {
    console.log(`FAIL  ${entry.model}  -> ${entry.error}`);
    continue;
  }
  const s = entry.score;
  console.log(
    `${s.pass ? "PASS" : "FAIL"}  ${entry.model.padEnd(32)} sections=${(s.sectionCoverage * 100).toFixed(0)}% paragraphs=${(s.paragraphCoverage * 100).toFixed(0)}% ` +
      `L1=${String(s.sizes.level1).padStart(3)} L2=${String(s.sizes.level2).padStart(3)} kw=${String(s.sizes.keywords).padStart(2)} ` +
      `kwFound=${(s.keywordAppearance * 100).toFixed(0)}% ${entry.ms}ms`
  );
  if (s.problems.length) console.log(`      problems: ${s.problems.join("; ")}`);
}

const winner = ranked.find((entry) => entry.ok && entry.score.pass);
console.log(`\nbest: ${winner ? winner.model : "none"}`);
