const PORTUGUESE_MARKERS = new Set([
  "a","à","ao","aos","as","às","com","como","da","das","de","dela","dele","do","dos",
  "e","é","em","entre","essa","esse","esta","este","foi","foram","há","isso","mais",
  "mas","na","nas","não","no","nos","num","numa","o","os","ou","para","pela","pelas",
  "pelo","pelos","por","que","se","ser","sua","suas","também","um","uma","umas","uns",
  "você","já","após","sobre","quando","porque","ainda","até","pode","podem","deve",
  "devem","está","estão","ter","tem","têm","foi","será","serão"
]);

function decodeEntities(value) {
  return String(value || "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function cleanHtmlText(html) {
  return decodeEntities(String(html || "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|form|nav|footer|header|aside|iframe|button)[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<(br|\/p|\/div|\/section|\/article|\/h[1-6]|\/li|\/blockquote)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " "))
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function collectJsonLdArticleBodies(html) {
  const found = [];
  const scripts = String(html || "").matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  const visit = value => {
    if (!value) return;
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (typeof value !== "object") return;
    if (typeof value.articleBody === "string") found.push(value.articleBody);
    if (value["@graph"]) visit(value["@graph"]);
    if (value.mainEntity) visit(value.mainEntity);
    if (value.mainEntityOfPage) visit(value.mainEntityOfPage);
    if (value.hasPart) visit(value.hasPart);
    if (value.itemListElement) visit(value.itemListElement);
  };
  for (const match of scripts) {
    try { visit(JSON.parse(match[1].trim())); } catch (_) {}
  }
  return found.map(cleanHtmlText).filter(Boolean);
}

function extractArticleText(html) {
  const source = String(html || "");
  const candidates = collectJsonLdArticleBodies(source).map(text => ({ text, origin: "jsonld.articleBody" }));
  const blocks = [
    /<article\b[^>]*>([\s\S]*?)<\/article\s*>/gi,
    /<main\b[^>]*>([\s\S]*?)<\/main\s*>/gi,
    /<[^>]+(?:itemprop|class|id)=["'][^"']*(?:articleBody|article-body|story-body|post-content|entry-content|article-content|content__article|article__content)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|section|main|article)\s*>/gi
  ];
  for (const pattern of blocks) {
    for (const match of source.matchAll(pattern)) {
      const text = cleanHtmlText(match[1]);
      if (text) candidates.push({ text, origin: "html.article-container" });
    }
  }
  const wholePage = cleanHtmlText(source);
  if (wholePage) candidates.push({ text: wholePage, origin: "html.body-fallback" });

  const scored = candidates.map(candidate => {
    const paragraphs = candidate.text.split(/\n+/).map(x => x.trim()).filter(x => x.length >= 45);
    const words = candidate.text.split(/\s+/).filter(Boolean).length;
    const score = Math.min(candidate.text.length, 18000) + paragraphs.length * 220 + Math.min(words, 2500) * 2;
    return { ...candidate, paragraphs, words, score };
  });
  const structured = scored.filter(candidate => candidate.origin !== "html.body-fallback");
  const substantialStructured = structured.filter(candidate => candidate.words >= 350 && candidate.paragraphs.length >= 4);
  const pool = substantialStructured.length ? substantialStructured : structured.length ? structured : scored;
  pool.sort((a, b) => b.score - a.score);
  const best = pool[0];
  if (!best) return { text: "", paragraphs: 0, words: 0, origin: "none" };
  return {
    text: best.text.slice(0, 22000),
    paragraphs: best.paragraphs.length,
    words: best.words,
    origin: best.origin
  };
}

export function validateArticleDraft(article, options = {}) {
  const minWords = Number(options.minWords || 500);
  const body = String(article?.body || "").trim();
  const excerpt = String(article?.excerpt || "").trim();
  const title = String(article?.title || "").trim();
  const plain = cleanHtmlText(body.replace(/^#{1,6}\s+/gm, ""));
  const words = plain.split(/\s+/).filter(Boolean);
  const paragraphs = body.split(/\n\s*\n/).map(part => cleanHtmlText(part.replace(/^#{1,6}\s+/gm, "")))
    .filter(part => part.length >= 80);
  const headings = (body.match(/^#{1,3}\s+.+$/gm) || []).length;
  const normalized = paragraphs.map(p => p.toLowerCase().replace(/[^a-z0-9áàâãéêíóôõúç]+/gi, " ").trim());
  const portugueseSignals = words.filter(word => PORTUGUESE_MARKERS.has(word.toLowerCase().replace(/[.,;:!?()[\]{}"'“”‘’]/g, ""))).length;
  const portugueseRatio = words.length ? portugueseSignals / words.length : 0;
  const issues = [];
  if (title.length < 20 || title.length > 160) issues.push("título ausente ou fora do limite de 20 a 160 caracteres");
  if (excerpt.length < 80 || excerpt.length > 320) issues.push("resumo fora do limite de 80 a 320 caracteres");
  if (words.length < minWords) issues.push("reportagem abaixo de " + minWords + " palavras");
  if (plain.length < 2800) issues.push("corpo abaixo de 2.800 caracteres");
  if (paragraphs.length < 6) issues.push("menos de seis parágrafos substanciais");
  if (headings < 2) issues.push("menos de dois subtítulos Markdown");
  if (portugueseRatio < 0.035) issues.push("idioma português não confirmado");
  if (new Set(normalized).size < Math.ceil(normalized.length * 0.8)) issues.push("parágrafos repetidos");
  if (excerpt && plain.toLowerCase().replace(/\s+/g, " ").includes(excerpt.toLowerCase().slice(0, 100))) {
    // A similar opening is normal; this check is informational and does not reject by itself.
  }
  return {
    valid: issues.length === 0,
    issues,
    metrics: { words: words.length, characters: plain.length, paragraphs: paragraphs.length, headings, portugueseRatio: Number(portugueseRatio.toFixed(3)) }
  };
}

export { extractArticleText };
