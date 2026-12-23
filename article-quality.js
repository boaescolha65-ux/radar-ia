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



const QUESTION_HEADING = /^(?:o que|como|por que|porque|para que|quando|onde|quem|qual|quais|quanto|quantos|quantas|é possível|vale a pena|há|existe|existem)\b/i;

/**
 * Normaliza a estrutura Markdown antes de salvar ou renderizar uma reportagem.
 * H1 do artigo fica no campo title; no corpo, #/##/### representam H2/H3/H4.
 */
export function normalizeArticleMarkdown(value) {
  let source = String(value || "").replace(/\\r\\n|\\n/g, "\n").replace(/\r\n?/g, "\n").trim();
  if (!source) return "";
  // Análises gravadas com quebras viradas em espaços: restaura título e parágrafos da seção.
  source = source.replace(/\s*#{1,3}\s+Análise do O Seu Radar\s+/i, "\n\n# Análise do O Seu Radar\n\n");
  const analysisAt = source.indexOf("# Análise do O Seu Radar");
  if (analysisAt >= 0) {
    const head = source.slice(0, analysisAt);
    const tail = source.slice(analysisAt).replace(/ {2,}(?=[A-ZÀ-Ú])/g, "\n\n");
    source = head + tail;
  }
  // Se o modelo inserir um subtítulo no fim de um parágrafo, separa-o em linha própria.
  source = source.replace(/([^\n])\s+(#{1,3}\s+[^\n#][^\n]*)/g, "$1\n\n$2");
  const lines = source.split("\n");
  const output = [];
  for (let raw of lines) {
    let line = raw.trim();
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      let text = heading[2].trim().replace(/\s+#+\s*$/, "");
      if (QUESTION_HEADING.test(text) && !/[?？]$/.test(text)) text += "?";
      if (output.length && output[output.length - 1] !== "") output.push("");
      output.push(heading[1] + " " + text);
      output.push("");
      continue;
    }
    output.push(line);
  }
  return output.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const PROMOTIONAL_PATTERNS = [
  /compre agora|garanta o seu|adquira já|saiba onde comprar|disponível para compra|acesse a loja|faça seu pedido/i,
  /conheça (?:o|a|os|as) novo(?:s|as)? (?:smartphone|celular|aparelho|produto|modelo)/i,
  /oferta por tempo limitado|condição especial|promoção imperdível|cupom de desconto/i,
  /preço sugerido de|preço promocional|parcelamento em até|frete grátis/i,
  /design premium|experiência incrível|desempenho excepcional|revolucionário|inovador e poderoso/i
];

export function isPromotionalProductContent(article) {
  const title = String(article?.title || "");
  const excerpt = String(article?.excerpt || "");
  const body = String(article?.body || "");
  const text = (title + "\n" + excerpt + "\n" + body).toLowerCase();
  const hits = PROMOTIONAL_PATTERNS.filter(pattern => pattern.test(text)).length;
  const productFocus = /smartphone|celular|tablet|notebook|fone de ouvido|rel[oó]gio inteligente|televisor|tv|produto|aparelho|dispositivo/i.test(title + " " + excerpt);
  const directSales = /compre agora|garanta o seu|adquira já|saiba onde comprar|acesse a loja|faça seu pedido|cupom de desconto/i.test(text);
  return directSales || (productFocus && hits >= 2);
}
export function validateArticleDraft(article, options = {}) {
  const minWords = Number(options.minWords || 500);
  const body = normalizeArticleMarkdown(article?.body || "");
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
  if (isPromotionalProductContent({ ...article, body })) issues.push("conteúdo predominantemente promocional ou orientado à venda de produto");
  if (title.length < 20 || title.length > 160) issues.push("título ausente ou fora do limite de 20 a 160 caracteres");
  if (excerpt.length < 80 || excerpt.length > 320) issues.push("resumo fora do limite de 80 a 320 caracteres");
  if (words.length < minWords) issues.push("reportagem abaixo de " + minWords + " palavras");
  if (plain.length < 2800) issues.push("corpo abaixo de 2.800 caracteres");
  if (paragraphs.length < 6) issues.push("menos de seis parágrafos substanciais");
  if (headings < 2) issues.push("menos de dois subtítulos Markdown");
  if (!/^#{1,3}\s+Análise do O Seu Radar\s*$/mi.test(body)) issues.push("falta a seção obrigatória de análise original '# Análise do O Seu Radar'");
  if (/[^\n]\n#{1,3}\s/m.test(body) || /#{1,3}\s+[^\n]+\n[^\n]/.test(body)) issues.push("subtítulos devem ficar sozinhos na linha, com uma linha em branco antes e depois");
  const questionHeadings = body.split("\n").filter(line => /^#{1,3}\s+/.test(line) && QUESTION_HEADING.test(line.replace(/^#{1,3}\s+/, "")));
  if (questionHeadings.some(line => !/[?？]$/.test(line.trim()))) issues.push("subtítulo formulado como pergunta sem ponto de interrogação");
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
