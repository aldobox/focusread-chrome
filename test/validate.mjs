import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { summarise } from "./summarise.mjs";
import { scoreSelection } from "./score.mjs";
import { MODEL } from "../shared/select.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const apiKey = process.env.OPENROUTER_API_KEY;
if (!apiKey) {
  console.error("error: OPENROUTER_API_KEY is not set");
  process.exit(1);
}

const syntheticHtml = fs.readFileSync(path.join(here, "fixtures/synthetic.html"), "utf8");

const cases = [
  { name: "synthetic", url: "https://example.test/synthetic", html: syntheticHtml },
  { name: "nytimes", url: "https://en.wikipedia.org/wiki/The_New_York_Times", html: undefined }
];

let allPassed = true;

for (const testCase of cases) {
  try {
    const result = await summarise({ url: testCase.url, model: MODEL, apiKey, html: testCase.html });
    const score = scoreSelection({ payload: result.payload, selections: result.selections });
    allPassed = allPassed && score.pass;

    console.log(`\n=== ${testCase.name} (${result.model}) ===`);
    console.log(`sections: ${score.sections}  paragraphs: ${score.paragraphs}  (${result.ms}ms)`);
    console.log(`section coverage: ${(score.sectionCoverage * 100).toFixed(0)}%   paragraph coverage: ${(score.paragraphCoverage * 100).toFixed(0)}%`);
    console.log(`sizes: L1=${score.sizes.level1} L2=${score.sizes.level2} keywords=${score.sizes.keywords}  max/paragraph=${score.maxPerParagraph}`);
    console.log(`keyword appearance: ${(score.keywordAppearance * 100).toFixed(0)}%`);
    console.log(`verdict: ${score.pass ? "PASS" : "FAIL"}`);
    if (score.problems.length) console.log(`problems: ${score.problems.join("; ")}`);
  } catch (error) {
    allPassed = false;
    console.log(`\n=== ${testCase.name} ===\nFAIL: ${error.message}`);
  }
}

console.log(`\nOVERALL: ${allPassed ? "PASS" : "FAIL"}`);
process.exit(allPassed ? 0 : 1);
