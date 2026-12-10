-- O Seu Radar — reparo de fonte e quarentena editorial dos 20 registros com corpos entre 68 e 268 caracteres.
-- Corrige o slug do ID 2199: a página original usa "unfazed", não "unphased".
UPDATE articles
SET source_url = 'https://techcrunch.com/2026/11/18/sam-altman-says-his-life-is-so-weird-that-hes-unfazed-by-andrew-garfield-in-upcoming-movie/'
WHERE id = 2199
  AND source_url LIKE '%sam-altman-says-his-life-is-so-weird-that-hes-unphased-by-andrew-garfield-in-upcoming-movie%';

-- Corrige a URL truncada do registro 2262 usando o endereço canônico da TechCrunch.
UPDATE articles
SET source_url = 'https://techcrunch.com/2026/11/19/apple-may-be-developing-its-own-ai-agent-that-runs-your-mac/'
WHERE id = 2262
  AND source_url LIKE '%apple-may-be-developing-its-own-ai-agent-that-runs-%';

-- Executar no D1 somente depois do deploy do PR #25.
-- Não apaga conteúdo, não altera título/fonte e não muda outros registros.
UPDATE articles
SET status = 'pending_review'
WHERE id IN (
  2180, 2187, 2189, 2192, 2193, 2195, 2198, 2199, 2202, 2203,
  2205, 2206, 2207, 2209, 2225, 2237, 2238, 2239, 2261, 2262
)
AND status = 'published'
AND LENGTH(TRIM(COALESCE(body, ''))) < 300;

-- Conferência posterior:
SELECT id, category, title, LENGTH(TRIM(COALESCE(body, ''))) AS body_chars,
       status, source_name, source_url, published_at
FROM articles
WHERE id IN (
  2180, 2187, 2189, 2192, 2193, 2195, 2198, 2199, 2202, 2203,
  2205, 2206, 2207, 2209, 2225, 2237, 2238, 2239, 2261, 2262
)
ORDER BY id;
