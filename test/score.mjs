const MIN_KEYWORDS = 3;
const MAX_KEYWORDS = 8;

function normalise(value) {
  return String(value).toLowerCase().replace(/\s+/g, " ").trim();
}

export function scoreSelection({ payload, selections }) {
  const level1 = selections.level1 || [];
  const level2 = selections.level2 || [];
  const level3 = selections.level3 || [];
  const level1Set = new Set(level1);
  const level2Set = new Set(level2);

  const paragraphs = payload.sections.flatMap((section) => section.paragraphs);
  const paragraphStats = paragraphs.map((ids) => ({
    size: ids.length,
    selected: ids.filter((id) => level1Set.has(id)).length
  }));
  const paragraphsCovered = paragraphStats.filter((stats) => stats.selected >= 1).length;
  const maxPerParagraph = paragraphStats.reduce((max, stats) => Math.max(max, stats.selected), 0);

  const sectionStats = payload.sections.map((section, index) => {
    const ids = section.paragraphs.flat();
    const selected = ids.filter((id) => level2Set.has(id)).length;
    const keywords = selections.sections?.[index]?.level3 || [];
    return { heading: section.heading, covered: selected >= 1, keywords: keywords.length };
  });
  const sectionsCovered = sectionStats.filter((stats) => stats.covered).length;

  const pageText = normalise(payload.sentences.map((sentence) => sentence.text).join(" "));
  const keywordFound = level3.filter((keyword) => pageText.includes(normalise(keyword))).length;

  const problems = [];
  if (level1.length === 0) problems.push("level1 empty");
  if ([...level2Set].some((id) => !level1Set.has(id))) problems.push("level2 not subset of level1");
  if (paragraphsCovered < paragraphs.length) problems.push(`${paragraphs.length - paragraphsCovered} paragraphs uncovered`);
  if (sectionsCovered < payload.sections.length) problems.push(`${payload.sections.length - sectionsCovered} sections uncovered`);
  if (maxPerParagraph > 2) problems.push(`a paragraph has ${maxPerParagraph} level1 sentences`);
  if (level3.length === 0) problems.push("no keywords");
  if (level3.length && keywordFound / level3.length < 0.6) problems.push("keywords mostly not found in text");

  const keywordSizes = sectionStats.map((stats) => stats.keywords);
  const keywordOk = keywordSizes.every((count) => count === 0 || (count >= MIN_KEYWORDS - 1 && count <= MAX_KEYWORDS));

  return {
    pass: problems.length === 0 && keywordOk,
    problems,
    paragraphCoverage: Number((paragraphsCovered / paragraphs.length).toFixed(3)),
    sectionCoverage: Number((sectionsCovered / payload.sections.length).toFixed(3)),
    paragraphs: paragraphs.length,
    sections: payload.sections.length,
    maxPerParagraph,
    sizes: { level1: level1.length, level2: level2.length, keywords: level3.length },
    keywordAppearance: level3.length ? Number((keywordFound / level3.length).toFixed(3)) : 0,
    keywordOk
  };
}
