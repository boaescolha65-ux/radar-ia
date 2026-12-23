const API_URL = "https://radar-ia-api.boaescolha65.workers.dev/api/articles.json?limit=100";
const SITE_URL = "https://oseuradar.com.br";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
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

function slugify(value) {
  return String(value || "noticia").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, 90).replace(/-+$/g, "") || "noticia";
}

function articleUrl(article) {
  const id = String(firstValue(article, ["id", "articleId", "article_id"]));
  return SITE_URL + "/noticia/" + slugify(firstValue(article, ["titlePt", "title_pt", "title"])) + "-" + encodeURIComponent(id);
}

function categoryName(article) {
  const raw = String(firstValue(article, ["category", "categoria"]) || "Tecnologia").trim();
  const normalized = raw.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (normalized.includes("inteligencia artificial") || normalized === "ia" || normalized.includes("artificial intelligence")) return "Inteligência Artificial";
  if (normalized.includes("tecnologia da informacao") || normalized === "tecnologia" || normalized === "ti" || normalized.includes("information technology")) return "Tecnologia da Informação";
  return raw;
}

function safeHttpUrl(value) {
  const raw = String(value || "").trim();
  if (!/^https?:\/\//i.test(raw)) return "";
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
  } catch (_) { return ""; }
}

function dateInfo(article) {
  const value = firstValue(article, ["publishedAt", "published_at", "createdAt", "created_at"]);
  if (!value) return { label: "Data não informada", iso: "" };
  // D1 CURRENT_TIMESTAMP é UTC, mas retorna texto sem sufixo. Interpretar explicitamente como UTC.
  const normalized = typeof value === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value) ? value.replace(" ", "T") + "Z" : value;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return { label: "Data não informada", iso: "" };
  return {
    label: new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric", timeZone: "America/Sao_Paulo" }).format(date),
    iso: date.toISOString()
  };
}

function renderMedia(article, title, priority = false) {
  const image = safeHttpUrl(firstValue(article, ["imageUrl", "image_url", "image", "thumbnail"]));
  if (!image) return "";
  return '<img src="' + escapeHtml(image) + '" alt="' + escapeHtml(title) + '" decoding="async" loading="' + (priority ? "eager" : "lazy") + '"' + (priority ? ' fetchpriority="high"' : "") + '>';
}

function summaryArticle(article) {
  const pick = keys => firstValue(article, keys);
  return {
    id: pick(["id", "articleId", "article_id"]),
    title: pick(["titlePt", "title_pt", "title"]),
    category: pick(["category", "categoria"]),
    excerpt: pick(["excerptPt", "excerpt_pt", "summaryPt", "summary_pt", "descriptionPt", "description_pt", "excerpt", "summary", "description"]),
    source_name: pick(["sourceName", "source_name", "source"]),
    source_url: pick(["sourceUrl", "source_url", "url"]),
    image_url: pick(["imageUrl", "image_url", "image", "thumbnail"]),
    published_at: pick(["publishedAt", "published_at", "createdAt", "created_at"]),
    video_url: pick(["videoUrl", "video_url"])
  };
}

function renderCard(article) {
  const title = String(firstValue(article, ["titlePt", "title_pt", "title"]) || "Notícia sem título").trim();
  const excerpt = String(firstValue(article, ["excerptPt", "excerpt_pt", "summaryPt", "summary_pt", "excerpt", "summary"]) || "").trim();
  const category = categoryName(article);
  const source = String(firstValue(article, ["sourceName", "source_name", "source"]) || "Fonte não informada").trim();
  const date = dateInfo(article);
  const url = articleUrl(article);
  const image = renderMedia(article, title);
  return '<article class="article-card"><div class="article-image">' + image + '</div><div class="article-content">' +
    '<span class="category-tag">' + escapeHtml(category) + '</span>' +
    '<h3><a href="' + escapeHtml(url) + '" aria-label="Abrir notícia: ' + escapeHtml(title) + '">' + escapeHtml(title) + '</a></h3>' +
    '<p class="article-excerpt">' + escapeHtml(excerpt || "Leia a publicação para conhecer os principais fatos, informações e referências desta notícia.") + '</p>' +
    '<div class="article-meta"><span>' + escapeHtml(source) + '</span><span>·</span><time' + (date.iso ? ' datetime="' + date.iso + '"' : "") + '>' + escapeHtml(date.label) + '</time></div>' +
    '<a class="article-link" href="' + escapeHtml(url) + '">Ler notícia →</a></div></article>';
}

function renderFeatured(article, compact = false, priority = false) {
  const title = String(firstValue(article, ["titlePt", "title_pt", "title"]) || "Notícia sem título").trim();
  const category = categoryName(article);
  const source = String(firstValue(article, ["sourceName", "source_name", "source"]) || "Fonte não informada").trim();
  const date = dateInfo(article);
  const url = articleUrl(article);
  return '<article class="featured-card">' + renderMedia(article, title, priority) +
    '<a class="featured-content" href="' + escapeHtml(url) + '">' +
    '<span class="featured-tag">' + escapeHtml(category) + '</span><h3>' + escapeHtml(title) + '</h3>' +
    '<div class="featured-meta">' + escapeHtml(source) + ' · ' + escapeHtml(date.label) + '</div></a></article>';
}

function normalizeArticles(payload) {
  const list = Array.isArray(payload) ? payload
    : Array.isArray(payload?.articles) ? payload.articles
    : Array.isArray(payload?.results) ? payload.results
    : Array.isArray(payload?.data) ? payload.data : [];
  const published = list.filter(article => article && firstValue(article, ["id", "articleId", "article_id"]) !== "" &&
    (!article.status || String(article.status).toLowerCase() === "published"));
  // Garantir as mais novas primeiro, mesmo se a API/cache devolver outra ordem.
  const time = article => {
    const value = firstValue(article, ["publishedAt", "published_at", "createdAt", "created_at"]);
    const normalized = typeof value === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value) ? value.replace(" ", "T") + "Z" : value;
    const parsed = Date.parse(normalized);
    return Number.isNaN(parsed) ? 0 : parsed;
  };
  return published.sort((a, b) => time(b) - time(a) ||
    Number(firstValue(b, ["id", "articleId", "article_id"])) - Number(firstValue(a, ["id", "articleId", "article_id"])));
}

export async function onRequest(context) {
  const shell = await context.next();
  if (!shell || !shell.ok) return shell;

  let articles = [];
  let apiAvailable = false;
  try {
    const upstream = await fetch(API_URL, {
      headers: { "Accept": "application/json", "Cache-Control": "no-cache" },
      // Sem cache na borda: notícia recém-aprovada tem que aparecer na home.
      cf: { cacheTtl: 0, cacheEverything: false }
    });
    if (upstream.ok) {
      articles = normalizeArticles(await upstream.json());
      apiAvailable = true;
    } else {
      console.error("SSR da página inicial: API respondeu HTTP", upstream.status);
    }
  } catch (error) {
    console.error("SSR da página inicial: falha ao consultar notícias:", String(error));
  }

  const visible = articles.slice(0, 100).map(summaryArticle);
  const initialPage = visible.slice(0, 12);
  const featured = initialPage.length >= 3
    ? renderFeatured(initialPage[0], false, true) + '<div class="featured-side">' + renderFeatured(initialPage[1], true) + renderFeatured(initialPage[2], true) + '</div>'
    : "";
  const cards = (initialPage.length >= 3 ? initialPage.slice(3) : initialPage).map(renderCard).join("");
  const fallback = apiAvailable
    ? '<div class="state-message"><strong>Nenhuma publicação disponível.</strong>Novas notícias aparecerão aqui assim que forem aprovadas.</div>'
    : '<div class="state-message"><strong>As notícias estão temporariamente indisponíveis.</strong>Por favor, tente novamente em alguns instantes.</div>';
  const updated = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date());

  const initialArticles = JSON.stringify(visible).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");

  const response = new HTMLRewriter()
    .on("body", {
      element(element) {
        element.prepend("<script>window.__INITIAL_ARTICLES__=" + initialArticles + ";</script>", { html: true });
      }
    })
    .on("#featuredArea", {
      element(element) {
        if (featured) {
          element.removeAttribute("hidden");
          element.setInnerContent(featured, { html: true });
        } else {
          element.setInnerContent("", { html: true });
        }
      }
    })
    .on("#articlesGrid", {
      element(element) {
        element.setInnerContent(cards || fallback, { html: true });
      }
    })
    .on("#loadMoreButton", {
      element(element) {
        if (visible.length > 12) {
          element.removeAttribute("hidden");
          element.setInnerContent("Carregar mais notícias (" + Math.min(12, visible.length - 12) + ")");
        }
      }
    })
    .on("#articleDetail", {
      element(element) {
        // A homepage nunca deve exibir placeholder ou conteúdo residual de artigo.
        element.setInnerContent("", { html: true });
      }
    })
    .on("#tickerText", {
      element(element) {
        if (articles.length) element.setInnerContent("Seleção editorial de tecnologia e IA, com fontes identificadas.");
      }
    })
    .on("#lastUpdate", {
      element(element) {
        if (articles.length) element.setInnerContent("Atualizado às " + updated);
      }
    })
    .transform(shell);

  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
  headers.set("CDN-Cache-Control", "no-store");
  headers.set("Cloudflare-CDN-Cache-Control", "no-store");
  headers.set("X-Robots-Tag", "index, follow");
  headers.set("Content-Type", "text/html; charset=utf-8");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
