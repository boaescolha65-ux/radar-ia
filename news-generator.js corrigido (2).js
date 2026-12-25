import { extractArticleText, validateArticleDraft, normalizeArticleMarkdown } from "./article-quality.js";

function sourceDateToSqlUtc(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const timestamp = Date.parse(raw);
  if (!Number.isFinite(timestamp)) return null;
  return new Date(timestamp).toISOString().replace("T", " ").replace(/\.\d{3}Z$/, "");
}

function titleTokens(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/).filter(token => token.length > 2 &&
      !/^(com|para|sobre|entre|como|mais|menos|uma|umas|uns|dos|das|que|por|seu|sua|seus|suas|the|and|for|from|with|this|that)$/.test(token));
}

function hasPortugueseTitle(value) {
  const title = String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const tokens = title.match(/[a-z0-9]+/g) || [];
  const markers = new Set(["a","ao","aos","as","com","como","da","das","de","do","dos","e","em","entre","essa","esse","esta","este","foi","foram","ha","isso","mais","mas","na","nas","nao","no","nos","o","os","ou","para","pela","pelo","por","que","se","seu","sua","tambem","um","uma","uns","sobre","quando","porque","ainda","ate","pode","podem","deve","devem","esta","estao","tera","serao"]);
  const portugueseVerbs = /\b(lanca|revela|anuncia|adota|amplia|muda|chega|ganha|perde|cresce|cria|aposta|integra|permite|passa|deve|pode|tera|sera|fica|deixa|torna|surge|entra|volta|confirma|admite|explica|mostra|apresenta|inclui|oferece|bloqueia|corrige|resolve|reforca|reduz|aumenta|exige|avalia|estuda|aprova|rejeita|preve|define|transforma|ameaca|protege|recebe|usa|adiciona|atualiza|comeca|aparece|busca|funciona|reune|traz|vai|tem|faz|fazem|marca|libera|custa|cai|sobe|chega)\b/;
  return tokens.some(token => markers.has(token)) || portugueseVerbs.test(title) || /[áàâãéêíóôõúç]/i.test(String(value || ""));
}

function titleSimilarity(a, b) {
  const left = new Set(titleTokens(a));
  const right = new Set(titleTokens(b));
  if (!left.size || !right.size) return 0;
  let intersection = 0;
  for (const token of left) if (right.has(token)) intersection++;
  return intersection / (left.size + right.size - intersection);
}

export async function runNewsGeneration(env) {
  console.log("[NEWS] início da geração", new Date().toISOString());
  if (!env.DB) throw new Error("D1 DB não configurado");
  const key = env.AI_API_KEY || env.GROQ_API_KEY || env.GROQ_API_TOKEN;
  if (!key) throw new Error("Configure AI_API_KEY ou GROQ_API_KEY como Secret no Worker");
  const daily = await env.DB.prepare("SELECT COUNT(*) AS total FROM articles WHERE created_at >= datetime('now','start of day')").first();
  if (Number(daily.total || 0) >= 6) { console.log("[NEWS] limite diário editorial de 6 notícias atingido", JSON.stringify({total:Number(daily.total||0)})); return { skipped: "daily_limit", total:Number(daily.total||0) }; }
  const dailyTotal = Number(daily.total || 0);
  const batchSize = Math.min(3, 6 - dailyTotal);
  console.log("[NEWS] limite diário editorial", JSON.stringify({total:dailyTotal, batchSize, dailyCap:6, maxPerRun:3}));
  const feeds = String(env.RSS_FEEDS || "").split(/\r?\n|;/).map(x => x.trim()).filter(x => /^https?:\/\//i.test(x)).slice(0, 12);
  if (!feeds.length) throw new Error("RSS_FEEDS não configurado");
  console.log("[NEWS] feeds configurados", JSON.stringify({count:feeds.length}));
  const all = await Promise.allSettled(feeds.map(async url => {
    const r = await fetch(url);
    if (!r.ok) throw new Error("Feed HTTP " + r.status);
    const xml = await r.text();
    const entries = [...xml.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)];
    return entries.map(m => {
      const b = m[2];
      const get = name => {
        const x = b.match(new RegExp("<" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)<\\/" + name + "\\s*>", "i"));
        return x ? x[1].replace(/<!\[CDATA\[|\]\]>/g, "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").trim() : "";
      };
      const link = get("link") || ((b.match(/<link\b[^>]*href=["']([^"']+)["']/i) || [])[1] || "");
      const imageTags = [...b.matchAll(/<(media:thumbnail|media:content|enclosure)\b[^>]*>/gi)].map(m=>m[0]);
      const imageCandidates = imageTags.map(tag => {
        const urlMatch = tag.match(/\burl=["']([^"']+)["']/i);
        const typeMatch = tag.match(/\btype=["']([^"']+)["']/i);
        const mediumMatch = tag.match(/\bmedium=["']([^"']+)["']/i);
        if (!urlMatch) return "";
        if (/media:content/i.test(tag) && (typeMatch || mediumMatch) && !/image/i.test((typeMatch?.[1] || mediumMatch?.[1] || ""))) return "";
        if (/enclosure/i.test(tag) && typeMatch && !/image/i.test(typeMatch[1])) return "";
        return urlMatch[1];
      }).filter(Boolean);
      const inlineImg = b.match(/<img\b[^>]*src=["']([^"']+)["']/i);
      if (inlineImg) imageCandidates.push(inlineImg[1]);
      return { title: get("title"), excerpt: get("description") || get("summary") || get("content"), link, date: get("pubDate") || get("published") || get("updated"), image: imageCandidates[0] || "", source: new URL(url).hostname.replace(/^www\./, "") };
    }).filter(x => x.title && x.link && /^https?:\/\//i.test(x.link));
  }));
  const items = [];
  for (let i=0;i<all.length;i++) {
    const r=all[i];
    if (r.status === "fulfilled") { items.push(...r.value); console.log("[NEWS] feed consultado", JSON.stringify({index:i+1,items:r.value.length})); }
    else console.error("[NEWS] falha no feed", JSON.stringify({index:i+1,error:String(r.reason)}));
  }
  console.log("[NEWS] total de itens RSS", items.length);
  items.sort((a,b) => (Date.parse(b.date)||0) - (Date.parse(a.date)||0));
  const recentResult = await env.DB.prepare(
    "SELECT title, title_pt FROM articles WHERE created_at >= datetime('now','-30 days') AND status IN ('published','pending_review','pending') ORDER BY created_at DESC LIMIT 1500"
  ).all();
  const recentTitles = (recentResult.results || []).flatMap(row => [row.title, row.title_pt]).filter(Boolean);
  const skippedLinks = new Set();
  const results = [];
  // Teto de tentativas generoso: em dias de pauta fraca (feriado), os itens
  // mais novos costumam ser listas/evergreen que reprovam na validação; sem
  // folga, a rodada acaba antes de chegar às pautas jornalísticas seguintes.
  const maxAttempts = batchSize + 12;
  let attempts = 0;
  for (let batch = 0; batch < batchSize && attempts < maxAttempts; batch++) {
  attempts++;
  let item = null;
  for (const x of items) {
    if (skippedLinks.has(x.link)) continue;
    // Pré-filtro editorial (não consome tentativa nem chamada de IA): listas de
    // compra, ofertas e evergreen de feriado que o prompt já descartaria.
    if (/\/(achados|ofertas|guias)\//i.test(x.link) ||
        /^\s*\d+\s+(melhores|filmes|jogos|presentes|gadgets|tablets|lançamentos|consoles|processadores|relógios|animes|achadinhos|ideias)\b/i.test(x.title) ||
        /\b(oferta|promoção|desconto|presente|lembrancinha|amigo secreto|para presentear|para comprar|vale a pena comprar)\b/i.test(x.title)) {
      continue;
    }
    const old = await env.DB.prepare("SELECT id FROM articles WHERE source_url = ? LIMIT 1").bind(x.link).first();
    if (old) continue;
    const duplicate = recentTitles.some(title => titleSimilarity(x.title, title) >= 0.62);
    if (duplicate) {
      console.log("[NEWS] pauta semelhante já cadastrada; ignorada", JSON.stringify({title:x.title}));
      continue;
    }
    item = x;
    break;
  }
  if (!item) { console.log("[NEWS] nenhum artigo novo elegível", JSON.stringify({items:items.length, batch})); break; }
  console.log("[NEWS] artigo selecionado", JSON.stringify({source:item.source,url:item.link,title:item.title}));
  let pageText = "";
  let extractionMetrics = { paragraphs: 0, words: 0, origin: "none" };
  let imageUrl = item.image || "";
  try {
    const r = await fetch(item.link, { headers: { "User-Agent": "OSeuRadarBot/1.0" } });
    if (r.ok) {
      const html = await r.text();
      if (!imageUrl) {
        const metaTags = [...html.matchAll(/<meta\b[^>]*>/gi)].map(x => x[0]);
        for (const tag of metaTags) {
          const key = (tag.match(/\b(?:property|name)=["']([^"']+)["']/i) || [])[1] || "";
          if (/^(og:image|og:image:url|twitter:image|twitter:image:src)$/i.test(key)) {
            const match = tag.match(/\bcontent=["']([^"']+)["']/i);
            if (match) { try { imageUrl = new URL(match[1], item.link).href; } catch (_) {} }
            if (imageUrl) break;
          }
        }
      }
      if (!imageUrl) {
        const scripts = [...html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
        const findImage = obj => {
          if (!obj || typeof obj !== "object") return "";
          if (Array.isArray(obj)) { for (const child of obj) { const found=findImage(child); if(found)return found; } return ""; }
          const direct=obj.image || obj.thumbnailUrl || obj.primaryImageOfPage;
          if (typeof direct === "string") return direct;
          if (Array.isArray(direct)) return direct.find(x=>typeof x==="string") || "";
          if (direct && typeof direct === "object") return direct.url || direct.contentUrl || "";
          if (obj["@graph"]) return findImage(obj["@graph"]);
          return "";
        };
        for (const script of scripts) {
          try { const found=findImage(JSON.parse(script[1].trim())); if(found){imageUrl=new URL(found,item.link).href;break;} } catch (_) {}
        }
      }
      if (!imageUrl) {
        for (const tag of [...html.matchAll(/<img\b[^>]*>/gi)].map(m=>m[0])) {
          const src=tag.match(/\b(?:src|data-src|data-original)=["']([^"']+)["']/i);
          if(src && !/(logo|icon|avatar|pixel|tracking)/i.test(src[1])) { try { imageUrl=new URL(src[1],item.link).href;break; } catch (_) {} }
        }
      }
      const extracted = extractArticleText(html);
      pageText = extracted.text;
      extractionMetrics = { paragraphs: extracted.paragraphs, words: extracted.words, origin: extracted.origin };
      console.log("[NEWS] extração do corpo da fonte", JSON.stringify({ url: item.link, ...extractionMetrics, characters: pageText.length }));
    }
  } catch (e) { console.warn("Falha ao ler matéria original", String(e)); }
  const evidenceText = pageText.replace(/\s+/g, " ").trim();
  if (evidenceText.length < 2500 || extractionMetrics.words < 350) {
    console.warn("[NEWS] fonte original sem reportagem substancial; pauta ignorada", JSON.stringify({url:item.link,characters:evidenceText.length,...extractionMetrics}));
    skippedLinks.add(item.link);
    batch--;
    continue;
  }
  try { if (imageUrl) imageUrl = new URL(imageUrl, item.link).href; } catch (_) { imageUrl = ""; }
  if (!(imageUrl.startsWith("http://") || imageUrl.startsWith("https://"))) imageUrl = "";
  console.log("[NEWS] imagem da fonte", JSON.stringify({found:!!imageUrl,url:imageUrl || null}));
  const prompt = "Você é editor de um veículo jornalístico brasileiro. Produza uma reportagem original em português brasileiro, entre 500 e 800 palavras quando a fonte sustentar esse desenvolvimento, mas nunca aumente o texto artificialmente. Use exclusivamente os fatos sustentados pelo CORPO DA REPORTAGEM EXTRAÍDO da página original. O resumo RSS serve apenas para identificar a pauta; não é evidência suficiente e não deve ser tratado como conteúdo integral. O título principal deve existir apenas no campo JSON title; não repita H1 no body. O campo title é obrigatório e DEVE estar escrito em português brasileiro natural, mesmo quando o título RSS ou a reportagem original estiver em inglês: traduza e adapte o título ao leitor brasileiro, preservando nomes próprios, marcas, produtos, siglas e números. Nunca copie um título em inglês para title nem para title_pt. O excerpt e o body também devem estar integralmente em português brasileiro. No body, use Markdown simples: # para H2, ## para H3 e ### para H4; não use HTML. Estruture a reportagem para responder: o que aconteceu; como funciona ou como ocorreu; qual é o contexto relevante; quem é afetado; o que muda concretamente para o leitor ou para o Brasil quando houver impacto real; quais são as limitações, riscos ou pontos ainda não esclarecidos. Escolha apenas as seções pertinentes ao tema, sem usar subtítulos genéricos ou repetir a mesma ideia. Não produza publicidade, publieditorial, release comercial ou texto de catálogo. Descarte pautas cujo conteúdo seja essencialmente promoção de produto, anúncio de smartphone/celular, lista de especificações, preço, disponibilidade ou convite de compra sem relevância pública independente, impacto verificável ou análise crítica. Um lançamento só deve virar notícia quando houver consequência tecnológica, regulatória, de mercado, segurança, acessibilidade ou comparação independente sustentada pela fonte; não elogie o produto nem use linguagem de marketing. A reportagem precisa oferecer valor além da manchete e do resumo da fonte: explique termos, consequências práticas e contexto com linguagem clara, mas não apresente opinião como fato. Diferencie fatos confirmados, declarações atribuídas e análise. Encerre obrigatoriamente com a seção '# Análise do O Seu Radar', com 2 ou 3 parágrafos de análise editorial própria: o que o fato significa para o leitor brasileiro, o que observar nos próximos passos e quais perguntas a fonte não responde — sem inventar fatos, apenas interpretando os fatos sustentados pela fonte. Não copie, não traduza literalmente e não reproduza longos trechos da fonte. Preserve nomes, datas, números e ressalvas. Não invente fontes adicionais, citações, estatísticas, testes, especialistas, cronogramas, preços, funcionalidades ou consequências. Se o corpo extraído não sustentar uma reportagem original e útil, retorne body vazio e explique a insuficiência no campo excerpt para que a pauta seja descartada. Não use conhecimento geral para preencher lacunas. Não invente nomes, datas, falas, números, preços, funcionalidades ou consequências. Evite frases promocionais, conclusões vazias, introduções genéricas e parágrafos que apenas repetem a manchete. O excerpt deve resumir o fato e seu principal significado, sem chamadas vagas. Classifique em exatamente uma categoria: Inteligência Artificial para IA generativa, modelos, aprendizado de máquina, robótica inteligente ou aplicações diretamente baseadas em IA; Tecnologia da Informação para os demais temas de tecnologia. Não classifique como IA por mera menção incidental. Retorne JSON válido com category, title, excerpt e body em Markdown simples; category deve ser exatamente Inteligência Artificial ou Tecnologia da Informação.";
  const ai = await fetch(env.AI_API_URL || "https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Authorization": "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ model: env.AI_MODEL || "llama-3.3-70b-versatile", temperature: 0.35, max_tokens: 3600, response_format: { type: "json_object" }, messages: [
      { role: "system", content: prompt },
      { role: "user", content: "Fonte: " + item.source + "\nURL: " + item.link + "\nTítulo: " + item.title + "\nResumo RSS: " + item.excerpt + "\nTexto principal extraído da página original: " + pageText.slice(0, 14000) }
    ] })
  });
  console.log("[NEWS] resposta Groq recebida", JSON.stringify({status:ai.status,ok:ai.ok}));
  const raw = await ai.text();
  if (!ai.ok) {
    // Erro da IA (ex.: rate limit) não aborta a rodada: pula a pauta.
    console.warn("[NEWS] Groq falhou; pauta ignorada", JSON.stringify({url:item.link,status:ai.status,detail:raw.slice(0,300)}));
    skippedLinks.add(item.link);
    batch--;
    continue;
  }
  let article;
  try {
    const data = JSON.parse(raw);
    article = JSON.parse(data.choices[0].message.content);
  } catch (e) {
    console.warn("[NEWS] resposta da IA inválida; pauta ignorada", JSON.stringify({url:item.link,error:String(e)}));
    skippedLinks.add(item.link);
    batch--;
    continue;
  }
  if (!hasPortugueseTitle(article.title)) {
    console.warn("[NEWS] título não reconhecido como português; solicitando adaptação", JSON.stringify({title:article.title}));
    const titleResponse = await fetch(env.AI_API_URL || "https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ model: env.AI_MODEL || "llama-3.3-70b-versatile", temperature: 0.1, max_tokens: 180, response_format: { type: "json_object" }, messages: [
        { role: "system", content: "Você é editor de um veículo jornalístico brasileiro. Reescreva o título fornecido em português brasileiro natural e jornalístico. Não traduza nomes próprios, marcas, produtos, siglas ou números. Não acrescente fatos. Retorne somente JSON válido no formato {\"title\":\"...\"}. O título não pode permanecer em inglês." },
        { role: "user", content: "Título original: " + String(article.title || "") + "\nContexto da notícia: " + String(article.excerpt || "") }
      ] })
    });
    const titleRaw = await titleResponse.text();
    if (!titleResponse.ok) throw new Error("Falha ao adaptar título para português: HTTP " + titleResponse.status);
    const titleData = JSON.parse(titleRaw);
    const translated = JSON.parse(titleData.choices[0].message.content);
    if (!hasPortugueseTitle(translated.title)) { console.warn("[NEWS] título sem português; pauta ignorada", JSON.stringify({url:item.link})); skippedLinks.add(item.link); batch--; continue; }
    article.title = String(translated.title).trim();
  }

  const rawCategory = String(article.category || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  let category;
  if (/^(inteligencia artificial|ia|artificial intelligence|ai)$/.test(rawCategory)) {
    category = "Inteligência Artificial";
  } else if (/^(tecnologia da informacao|tecnologia|ti|tech|technology|information technology)$/.test(rawCategory)) {
    category = "Tecnologia da Informação";
  } else {
    const classificationText = [item.title, item.excerpt, article.title, article.excerpt].join(" ").toLowerCase();
    const aiSignals = /\b(intelig[eê]ncia artificial|intelig[eê]ncias artificiais|ia generativa|generative ai|artificial intelligence|machine learning|aprendizado de m[aá]quina|deep learning|modelo de linguagem|large language model|\bllm\b|chatgpt|gemini|claude|gpt[-\s]?\d|copilot|agente de ia|ai agent)\b/i;
    category = aiSignals.test(classificationText) ? "Inteligência Artificial" : "Tecnologia da Informação";
  }
  article.body = normalizeArticleMarkdown(article.body);
  const excerptLength = String(article.excerpt || "").trim().length;
  const quality = validateArticleDraft(article, { minWords: 500 });
  if (!quality.valid) {
    console.warn("[NEWS] validação editorial reprovada; pauta ignorada", JSON.stringify({url:item.link,issues:quality.issues,metrics:quality.metrics}));
    skippedLinks.add(item.link);
    batch--;
    continue;
  }
  const { words: wordCount, paragraphs, headings, characters: bodyCharacters } = quality.metrics;
  console.log("[NEWS] critérios estruturais validados", JSON.stringify({wordCount,paragraphs,headings,bodyCharacters,excerptLength,evidenceChars:evidenceText.length,sourceExtraction:extractionMetrics}));
  const status = "pending_review"; // Publicação automática desativada: toda pauta exige revisão humana.
  const sourcePublishedAt = sourceDateToSqlUtc(item.date);
  if (!sourcePublishedAt) console.warn("[NEWS] data original ausente ou inválida; usando horário de recebimento", JSON.stringify({source:item.source,rawDate:item.date || null}));
  const saved = await env.DB.prepare("INSERT INTO articles (category,title,excerpt,body,source_name,source_url,status,created_at,published_at,title_pt,excerpt_pt,body_pt,image_url,video_url) VALUES (?,?,?,?,?,?,?,CURRENT_TIMESTAMP,COALESCE(?,CURRENT_TIMESTAMP),?,?,?,?,NULL)").bind(category,article.title,article.excerpt,article.body,item.source,item.link,status,sourcePublishedAt,article.title,article.excerpt,article.body,imageUrl || null).run();
  const result = { ok: true, id: saved.meta.last_row_id, title: article.title, status: status };
  results.push(result);
  recentTitles.push(item.title, article.title);
  console.log("[NEWS] notícia gravada no D1", JSON.stringify({batch:batch+1, result}));
  }
  console.log("[NEWS] lote concluído", JSON.stringify({generated:results.length, batchSize}));
  return { ok: results.length > 0, generated: results.length, results };
}