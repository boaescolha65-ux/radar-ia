-- O Seu Radar — quarentena editorial dos 20 registros com corpos entre 68 e 268 caracteres.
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
