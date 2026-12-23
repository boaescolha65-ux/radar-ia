import test from "node:test";
import assert from "node:assert/strict";
import { extractArticleText, validateArticleDraft, normalizeArticleMarkdown, isPromotionalProductContent } from "../article-quality.js";

const paragraphThemes = [
  "As organizações precisam avaliar a origem dos documentos, a qualidade dos dados e as permissões concedidas aos sistemas automatizados. ",
  "No ambiente corporativo, a ferramenta pode reduzir tarefas repetitivas, desde que os funcionários revisem resultados e mantenham supervisão humana. ",
  "A integração com plataformas existentes depende de padrões técnicos, segurança da informação e políticas internas de acesso. ",
  "Para pequenas empresas brasileiras, custos de implantação, suporte em português e adequação à legislação também pesam na decisão. ",
  "Especialistas recomendam começar com projetos delimitados, medir erros e comparar o tempo economizado com os custos operacionais. ",
  "Os ganhos não são automáticos: documentos desatualizados e dados incompletos podem comprometer respostas produzidas por inteligência artificial. ",
  "Antes de ampliar o uso, gestores devem estabelecer auditoria, registro de decisões e canais para corrigir informações incorretas. ",
  "O avanço da tecnologia amplia possibilidades, mas exige transparência sobre limitações, privacidade e responsabilidade por cada decisão. "
];
const articleBody = `# Uma mudança na rotina empresarial\n
${paragraphThemes.map((p, i) => `${i === 3 ? "## O que muda na prática\n\n" : ""}${p.repeat(9)}`).join("\n\n")}\n\n# Análise do O Seu Radar\n\n${paragraphThemes[0].repeat(4)}`;

test("prefere o corpo de article ao texto de navegação da página", () => {
  const paragraphs = Array.from({ length: 8 }, (_, i) =>
    `<p>Parágrafo ${i + 1}. ${paragraphThemes[i].repeat(8)}</p>`
  ).join("");
  const html = `<html><body><nav>${"Menu e navegação ".repeat(500)}</nav><article>${paragraphs}</article></body></html>`;
  const extracted = extractArticleText(html);
  assert.equal(extracted.origin, "html.article-container");
  assert.ok(extracted.words >= 350);
  assert.equal(extracted.paragraphs, 8);
});

test("rejeita chamada curta que não contém reportagem", () => {
  const result = validateArticleDraft({
    title: "Empresa apresenta nova tecnologia para automação",
    excerpt: "A empresa apresentou uma ferramenta voltada à organização de documentos e tarefas corporativas.",
    body: "A empresa lançou um recurso de inteligência artificial."
  });
  assert.equal(result.valid, false);
  assert.ok(result.issues.some(issue => issue.includes("500 palavras")));
});

test("aceita reportagem em português com estrutura e extensão suficientes", () => {
  const result = validateArticleDraft({
    title: "Empresa apresenta nova tecnologia para automação",
    excerpt: "A empresa apresentou uma ferramenta voltada à organização de documentos e tarefas corporativas.",
    body: articleBody
  });
  assert.equal(result.valid, true, result.issues.join("; "));
  assert.ok(result.metrics.words >= 500);
  assert.ok(result.metrics.paragraphs >= 6);
  assert.ok(result.metrics.headings >= 2);
});


test("normaliza subtítulos para linha própria, espaçamento e interrogação", () => {
  const normalized = normalizeArticleMarkdown("Texto inicial. ## O que muda na prática\nParágrafo seguinte.\n### Como funciona");
  assert.match(normalized, /\n\n## O que muda na prática\?\n\n/);
  assert.match(normalized, /\n\n### Como funciona\?$/);
});

test("identifica conteúdo de venda disfarçado de notícia", () => {
  assert.equal(isPromotionalProductContent({
    title: "Conheça o novo smartphone da marca",
    excerpt: "O aparelho chega ao mercado com preço promocional e parcelamento em até 12 vezes.",
    body: "Compre agora e garanta o seu."
  }), true);
});

test("não classifica automaticamente notícia legítima sobre produto como publicidade", () => {
  assert.equal(isPromotionalProductContent({
    title: "Novo smartphone amplia suporte a atualizações de segurança",
    excerpt: "A mudança pode alterar a política de suporte do setor.",
    body: "A reportagem analisa impactos de segurança, privacidade e atualizações para consumidores."
  }), false);
});
