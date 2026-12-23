import { normalizeArticleMarkdown } from "../../article-quality.js";

const API_BASE = "https://radar-ia-api.boaescolha65.workers.dev/api/articles.json";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function firstValue(article, keys) {
  for (const key of keys) {
    const value = article?.[key];
    if (value !== undefined && value !== null && String(value).trim() !== "") return value;
  }
  return "";
}

function renderInline(text) {
  let value = escapeHtml(text);
  value = value.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  value = value.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  value = value.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  value = value.replace(/`([^`]+)`/g, "<code>$1</code>");
  return value;
}

function renderMarkdown(markdown) {
  const lines = normalizeArticleMarkdown(markdown).split("\n");
  const output = [];
  let paragraph = [];
  let listType = null;
  let inAnalysis = false;

  const flushParagraph = () => {
    if (paragraph.length) {
      output.push("<p>" + paragraph.map(renderInline).join(" ") + "</p>");
      paragraph = [];
    }
  };
  const closeList = () => {
    if (listType) {
      output.push(listType === "ol" ? "</ol>" : "</ul>");
      listType = null;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) { flushParagraph(); closeList(); continue; }

    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      flushParagraph(); closeList();
      const level = Math.min(4, Math.max(2, heading[1].length + 1));
      if (/^Análise do O Seu Radar$/i.test(heading[2].trim())) {
        if (inAnalysis) output.push("</section>");
        output.push('<section class="editorial-analysis">');
        inAnalysis = true;
      } else if (inAnalysis) {
        output.push("</section>");
        inAnalysis = false;
      }
      output.push("<h" + level + ">" + renderInline(heading[2]) + "</h" + level + ">");
      continue;
    }
    if (/^---+$/.test(line)) { flushParagraph(); closeList(); output.push("<hr>"); continue; }

    const bullet = line.match(/^[-*•]\s+(.+)$/);
    const numbered = line.match(/^\d+[.)]\s+(.+)$/);
    if (bullet || numbered) {
      flushParagraph();
      const nextType = numbered ? "ol" : "ul";
      if (listType !== nextType) { closeList(); output.push("<" + nextType + ">"); listType = nextType; }
      output.push("<li>" + renderInline((bullet || numbered)[1]) + "</li>");
      continue;
    }

    closeList();
    paragraph.push(line);
  }
  flushParagraph();
  closeList();
  if (inAnalysis) output.push("</section>");
  return output.join("\n");
}

function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "long", timeZone: "America/Sao_Paulo"
  }).format(date);
}

function slugifyTitle(value) {
  return String(value || 'noticia').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function relatedTokens(article) {
  const text = [
    firstValue(article, ['titlePt', 'title_pt', 'title']),
    firstValue(article, ['excerptPt', 'excerpt_pt', 'excerpt'])
  ].join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const stop = /^(para|como|sobre|entre|mais|menos|uma|uns|das|dos|que|com|sem|por|seu|sua|seus|suas|the|and|for|from|with|this|that|news|novo|nova|novos|novas|após|depois|antes|brasil|mundo)$/;
  return new Set(text.replace(/[^a-z0-9]+/g, ' ').split(/\s+/).filter(token => token.length > 3 && !stop.test(token)));
}

function relatedScore(left, right) {
  let shared = 0;
  for (const token of left) if (right.has(token)) shared++;
  const union = left.size + right.size - shared;
  return { shared, score: union ? shared / union : 0 };
}

function renderRelatedArticles(articles, currentArticle) {
  const currentId = String(currentArticle.id);
  const currentCategory = String(firstValue(currentArticle, ['category', 'categoria']) || '');
  const candidates = (Array.isArray(articles) ? articles : []).filter(item => item && String(item.id) !== currentId && item.status === 'published');
  const currentTokens = relatedTokens(currentArticle);
  const scored = candidates.map(item => {
    const relevance = relatedScore(currentTokens, relatedTokens(item));
    const sameCategory = String(firstValue(item, ['category', 'categoria']) || '') === currentCategory;
    return { item, score: relevance.score + (sameCategory ? 0.025 : 0), shared: relevance.shared, sameCategory };
  });
  const relevant = scored.filter(entry => entry.shared >= 2 && entry.score >= 0.07)
    .sort((a, b) => b.score - a.score);
  const fallback = scored.filter(entry => !relevant.includes(entry))
    .sort((a, b) => Number(b.sameCategory) - Number(a.sameCategory));
  const related = [...relevant, ...fallback].slice(0, 3).map(entry => entry.item);
  if (!related.length) return '';
  const cards = related.map(item => {
    const title = String(firstValue(item, ['titlePt', 'title_pt', 'title']) || 'Notícia').trim();
    const category = String(firstValue(item, ['category', 'categoria']) || 'Tecnologia').trim();
    const excerpt = String(firstValue(item, ['excerptPt', 'excerpt_pt', 'excerpt']) || '').trim().slice(0, 185);
    const source = String(firstValue(item, ['sourceName', 'source_name']) || 'O Seu Radar').trim();
    const date = formatDate(firstValue(item, ['publishedAt', 'published_at', 'createdAt', 'created_at']));
    const image = String(firstValue(item, ['imageUrl', 'image_url', 'image', 'thumbnail']) || '').trim();
    let safeImage = '';
    try { const parsedImage = new URL(image); if (parsedImage.protocol === 'https:' || parsedImage.protocol === 'http:') safeImage = parsedImage.href; } catch (_) {}
    const url = '/noticia/' + slugifyTitle(title) + '-' + encodeURIComponent(String(item.id));
    return '<article class="article-card"><div class="article-image">' + (safeImage ? '<img src="' + escapeHtml(safeImage) + '" alt="" loading="lazy">' : '') + '</div><div class="article-content"><span class="category-tag">' + escapeHtml(category) + '</span><h3><a href="' + escapeHtml(url) + '">' + escapeHtml(title) + '</a></h3><p class="article-excerpt">' + escapeHtml(excerpt) + '</p><div class="article-meta"><span>' + escapeHtml(source) + '</span><span>·</span><time>' + escapeHtml(date) + '</time></div><a class="article-link" href="' + escapeHtml(url) + '">Ler notícia →</a></div></article>';
  }).join('\n');
  return '<section class="related-section" aria-labelledby="relatedArticlesTitle"><h2 id="relatedArticlesTitle">Leia também</h2><p>Continue explorando notícias relacionadas a este assunto.</p><div class="related-articles">' + cards + '</div></section>';
}

function renderArticle(article, canonical, relatedArticles = []) {
  const title = String(firstValue(article, ["titlePt", "title_pt", "title"]) || "Notícia").trim();
  const category = String(firstValue(article, ["category", "categoria"]) || "Tecnologia").trim();
  const excerpt = String(firstValue(article, ["excerptPt", "excerpt_pt", "excerpt"]) || "").trim();
  const body = String(firstValue(article, ["bodyPt", "body_pt", "body"]) || "").trim();
  const source = String(firstValue(article, ["sourceName", "source_name"]) || "O Seu Radar").trim();
  const sourceUrl = String(firstValue(article, ["sourceUrl", "source_url"]) || "").trim();
  const image = String(firstValue(article, ["imageUrl", "image_url", "image", "thumbnail"]) || "").trim();
  const publishedAt = firstValue(article, ["publishedAt", "published_at", "createdAt", "created_at"]);
  const dateText = formatDate(publishedAt);
  const safeImage = /^https?:\/\//i.test(image) ? image : "";
  const safeSourceUrl = /^https?:\/\//i.test(sourceUrl) ? sourceUrl : "";
  const description = (excerpt || body.replace(/[#*\n]/g, " ").replace(/\s+/g, " ")).slice(0, 300);

  const media = safeImage
    ? '<img class="detail-image" src="' + escapeHtml(safeImage) + '" alt="' + escapeHtml(title) + '" fetchpriority="high">'
    : "";

  const sourceMarkup = safeSourceUrl
    ? '<a href="' + escapeHtml(safeSourceUrl) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(source) + '</a>'
    : escapeHtml(source);

  const articleHtml = [
    '<span class="category-tag">' + escapeHtml(category) + '</span>',
    '<h1>' + escapeHtml(title) + '</h1>',
    '<div class="detail-meta"><span>' + escapeHtml(source) + '</span><span aria-hidden="true">·</span><time' +
      (publishedAt ? ' datetime="' + escapeHtml(new Date(publishedAt).toISOString()) + '"' : '') + '>' +
      escapeHtml(dateText) + '</time></div>',
    '<p class="editorial-byline">Editado e revisado por: <a href="/autor/cezar-pessoa" rel="author"><strong>Cézar Pessoa</strong></a></p>',
    media,
    safeImage ? '<p class="image-credit">Imagem: ' + escapeHtml(source) + ' (fonte original)</p>' : '',
    excerpt ? '<p class="article-subtitle">' + escapeHtml(excerpt) + '</p>' : '',
    '<div class="article-detail-content">' + renderMarkdown(body) + '</div>',
    '<div class="source-box"><strong>Fonte original:</strong> ' + sourceMarkup + '</div>',
    '<p class="editorial-feedback">Encontrou um erro ou informação desatualizada? <!--email_off--><a href="mailto:boaescolha65@gmail.com?subject=' + encodeURIComponent("Correção editorial: " + title) + '">Solicite uma correção</a><!--/email_off-->.</p>',
    renderRelatedArticles(relatedArticles, article)
  ].join("\n");

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    "headline": title,
    "description": description,
    "datePublished": publishedAt ? new Date(publishedAt).toISOString() : undefined,
    "dateModified": publishedAt ? new Date(publishedAt).toISOString() : undefined,
    "image": safeImage ? [safeImage] : undefined,
    "mainEntityOfPage": canonical,
    "author": { "@type": "Person", "name": "Cézar Pessoa", "url": "https://oseuradar.com.br/autor/cezar-pessoa" },
    "editor": { "@type": "Person", "name": "Cézar Pessoa" },
    "reviewedBy": { "@type": "Person", "name": "Cézar Pessoa" },
    "publisher": {
      "@type": "Organization",
      "name": "O Seu Radar",
      "url": "https://oseuradar.com.br/"
    }
  };

  return { title, description, canonical, articleHtml, jsonLd };
}

export async function onRequest(context) {
  const rawSlug = Array.isArray(context.params.slug)
    ? context.params.slug.join("/")
    : String(context.params.slug || "");
  const decodedSlug = (() => {
    try { return decodeURIComponent(rawSlug); } catch { return rawSlug; }
  })();
  const match = decodedSlug.match(/(?:^|[-/])(\d+)\/?$/);

  if (!match) return context.next();

  const id = match[1];
  let article;

  try {
    const apiUrl = API_BASE + "?id=" + encodeURIComponent(id);
    const apiResponse = await fetch(apiUrl, {
      headers: { "Accept": "application/json" },
      cf: { cacheTtl: 60, cacheEverything: true }
    });
    if (!apiResponse.ok) {
      return new Response(apiResponse.status === 404 ? "Notícia não encontrada." : "Publicação temporariamente indisponível.", {
        status: apiResponse.status === 404 ? 404 : 503,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
      });
    }
    article = await apiResponse.json();
    if (!article || String(article.id) !== id || article.status !== "published") {
      return new Response("Notícia não encontrada.", {
        status: 404,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
      });
    }
  } catch (error) {
    console.error("Falha ao preparar notícia para renderização:", error);
    return new Response("Publicação temporariamente indisponível.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
    });
  }

  let relatedArticles = [];
  try {
    const listResponse = await fetch(API_BASE + '?limit=100', { headers: { 'Accept': 'application/json' }, cf: { cacheTtl: 60, cacheEverything: true } });
    if (listResponse.ok) {
      const payload = await listResponse.json();
      const list = Array.isArray(payload) ? payload : payload.articles;
      if (Array.isArray(list)) relatedArticles = list.filter(item => item && item.status === 'published');
    }
  } catch (error) { console.error('Falha ao carregar notícias relacionadas:', error); }

  const resourcesMarkup = '<section class="article-resources" aria-labelledby="articleResourcesTitle"><div class="section-kicker">Guias e ferramentas</div><h2 id="articleResourcesTitle">Recursos práticos para o seu dia a dia digital</h2><p>Além das notícias, reunimos orientações que ajudam você a aplicar tecnologia com mais segurança e autonomia.</p><div class="article-resources-panel"><h3>Checklist gratuito de proteção digital</h3><p>Revise cuidados importantes com senhas, autenticação em duas etapas, links suspeitos, atualizações, alertas de acesso e backups. A ferramenta funciona no próprio navegador e não envia suas marcações ao portal.</p><a class="button button-primary" href="/checklist-seguranca-digital.html">Abrir checklist de segurança</a></div></section>';

  const shell = await context.next();
  if (!shell.ok) return shell;

  const canonical = new URL(context.request.url);
  canonical.search = "";
  canonical.hash = "";
  const rendered = renderArticle(article, canonical.href, relatedArticles);
  const initialArticles = JSON.stringify([article, ...relatedArticles.filter(item => String(item.id) !== id).slice(0, 3)]).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');

  const response = new HTMLRewriter()
    .on("title", {
      element(element) { element.setInnerContent(rendered.title + " | O Seu Radar"); }
    })
    .on("#pageDescription", {
      element(element) { element.setAttribute("content", rendered.description); }
    })
    .on("#pageCanonical", {
      element(element) { element.setAttribute("href", rendered.canonical); }
    })
    .on("#ogType", {
      element(element) { element.setAttribute("content", "article"); }
    })
    .on("#ogTitle", {
      element(element) { element.setAttribute("content", rendered.title + " | O Seu Radar"); }
    })
    .on("#ogDescription", {
      element(element) { element.setAttribute("content", rendered.description); }
    })
    .on("#ogUrl", {
      element(element) { element.setAttribute("content", rendered.canonical); }
    })
    .on("#homePage", {
      element(element) {
        // A página de artigo não deve conter a listagem nem o hero da homepage.
        // Esvaziar o nó também remove placeholders do HTML-fonte recebido por crawlers.
        element.setInnerContent("", { html: true });
        element.setAttribute("hidden", "");
      }
    })
    .on("#aboutPage", {
      element(element) {
        element.setInnerContent("", { html: true });
        element.setAttribute("hidden", "");
      }
    })
    .on("#faq", {
      element(element) {
        element.setInnerContent("", { html: true });
        element.setAttribute("hidden", "");
      }
    })
    .on("#contato", {
      element(element) {
        element.setInnerContent("", { html: true });
        element.setAttribute("hidden", "");
      }
    })
    .on("#retryButton", {
      element(element) { element.remove(); }
    })
    .on(".load-more-wrap", {
      element(element) { element.remove(); }
    })
    .on(".pix-support", {
      element(element) { element.remove(); }
    })
    .on("#articlePage", {
      element(element) { element.setAttribute("class", "article-page visible"); }
    })
    .on("#articleDetail", {
      element(element) {
        element.setInnerContent(rendered.articleHtml, { html: true });
        element.after(`<section class="pix-support" aria-labelledby="pixSupportTitle"><div class="pix-support-text"><div class="section-kicker">Apoie o jornalismo independente</div><h2 id="pixSupportTitle">O Seu Radar é gratuito — e pode continuar assim com a sua ajuda</h2><p>Produzimos análises e guias originais sobre tecnologia e inteligência artificial, sem paywall. Se o conteúdo te ajuda, considere um apoio voluntário via Pix, no valor que couber para você. É rápido, sem cadastro e sem compromisso.</p><div class="pix-amounts" role="group" aria-label="Escolha o valor do apoio"><button type="button" class="pix-amount" data-pix-img="/assets/pix-apoio-5.png" data-pix-code="00020126330014br.gov.bcb.pix01116582947630452040000530398654045.005802BR5924JULIO CEZAR ALVES PESSOA6009SAO PAULO62130509OSEURADAR6304FA74" data-pix-label="R$ 5,00">R$ 5</button><button type="button" class="pix-amount" data-pix-img="/assets/pix-apoio-10.png" data-pix-code="00020126330014br.gov.bcb.pix011165829476304520400005303986540510.005802BR5924JULIO CEZAR ALVES PESSOA6009SAO PAULO62130509OSEURADAR6304A104" data-pix-label="R$ 10,00">R$ 10</button><button type="button" class="pix-amount" data-pix-img="/assets/pix-apoio-20.png" data-pix-code="00020126330014br.gov.bcb.pix011165829476304520400005303986540520.005802BR5924JULIO CEZAR ALVES PESSOA6009SAO PAULO62130509OSEURADAR63043D45" data-pix-label="R$ 20,00">R$ 20</button><button type="button" class="pix-amount" data-pix-img="/assets/pix-apoio-livre.png" data-pix-code="00020126330014br.gov.bcb.pix0111658294763045204000053039865802BR5924JULIO CEZAR ALVES PESSOA6009SAO PAULO62130509OSEURADAR6304262A" data-pix-label="outro valor">Outro valor</button></div><p class="pix-note">Ao confirmar no seu banco, confira o recebedor: <strong>Júlio Cézar Alves Pessoa</strong>.</p></div><div class="pix-support-qr"><img class="pix-qr" src="/assets/pix-apoio-10.png" alt="QR Code Pix para apoiar o O Seu Radar" width="220" height="220" loading="lazy"><p class="pix-selected">Valor selecionado: <strong>R$ 10,00</strong></p><button type="button" class="button button-primary pix-copy" data-pix-code="00020126330014br.gov.bcb.pix011165829476304520400005303986540510.005802BR5924JULIO CEZAR ALVES PESSOA6009SAO PAULO62130509OSEURADAR6304A104">Copiar código Pix</button><p class="pix-copied" hidden>Código copiado. É só colar no app do seu banco.</p></div></section><script>
document.querySelectorAll('.pix-support').forEach(function(box){
  var img=box.querySelector('.pix-qr'), sel=box.querySelector('.pix-selected strong'),
      copy=box.querySelector('.pix-copy'), done=box.querySelector('.pix-copied');
  box.querySelectorAll('.pix-amount').forEach(function(btn){
    btn.addEventListener('click',function(){
      img.src=btn.dataset.pixImg; sel.textContent=btn.dataset.pixLabel;
      copy.dataset.pixCode=btn.dataset.pixCode; done.hidden=true;
      box.querySelectorAll('.pix-amount').forEach(function(b){b.classList.toggle('active',b===btn)});
    });
  });
  var first=box.querySelector('[data-pix-label="R$ 10,00"]'); if(first) first.classList.add('active');
  copy.addEventListener('click',function(){
    var code=copy.dataset.pixCode;
    function ok(){done.hidden=false}
    if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(code).then(ok).catch(function(){fallback()})}else{fallback()}
    function fallback(){var t=document.createElement('textarea');t.value=code;document.body.appendChild(t);t.select();try{document.execCommand('copy');ok()}catch(e){}t.remove()}
  });
});
</script>` + resourcesMarkup, { html: true });
      }
    })
    .on("#articlesGrid", {
      element(element) {
        // A página individual não deve carregar o placeholder da listagem da homepage.
        element.setInnerContent("", { html: true });
      }
    })
    .on("#featuredArea", {
      element(element) {
        element.setInnerContent("", { html: true });
        element.setAttribute("hidden", "");
      }
    })
    .on("body", {
      element(element) {
        element.setAttribute("class", "article-view");
        element.prepend("<script>window.__INITIAL_ARTICLE__=" + JSON.stringify(article).replace(/</g, "\\u003c") + ";window.__INITIAL_ARTICLES__=" + initialArticles + ";</script>", { html: true });
      }
    })
    .on("head", {
      element(element) {
        element.append('<meta property="og:image" content="' + escapeHtml(firstValue(article, ["imageUrl", "image_url", "image"]) || "") + '">', { html: true });
        element.append('<script id="articleStructuredData" type="application/ld+json">' + JSON.stringify(rendered.jsonLd).replace(/</g, "\\u003c") + '</script>', { html: true });
      }
    })
    .transform(shell);

  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
  headers.set("CDN-Cache-Control", "no-store");
  headers.set("Cloudflare-CDN-Cache-Control", "no-store");
  headers.set("X-Robots-Tag", "index, follow");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
