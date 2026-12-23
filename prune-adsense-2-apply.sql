-- O Seu Radar — poda do acervo para o AdSense (passo 2: aplicar)
-- Pré-requisito: ter rodado prune-adsense-1-preview.sql e aprovado a lista.
-- Nada é apagado: o que sai vira status 'archived' (some da home, da API e do
-- sitemap, pois todos filtram status='published'). Rollback no passo 3.

-- Backup completo da tabela antes da poda (rode uma única vez)
CREATE TABLE IF NOT EXISTS articles_backup_20261222 AS SELECT * FROM articles;

-- Arquiva tudo que está publicado e NÃO está entre as 30 melhores por categoria
WITH candidatas AS (
  SELECT id, category, published_at,
    LENGTH(TRIM(COALESCE(NULLIF(body_pt,''), body, ''))) AS chars,
    ROW_NUMBER() OVER (
      PARTITION BY LOWER(TRIM(COALESCE(NULLIF(title_pt,''), title)))
      ORDER BY published_at DESC, id DESC
    ) AS dup_rank
  FROM articles
  WHERE status = 'published'
    AND LENGTH(TRIM(COALESCE(NULLIF(body_pt,''), body, ''))) >= 2800
    AND COALESCE(source_url,'') LIKE 'http%'
    AND COALESCE(image_url,'') LIKE 'http%'
    AND LOWER(COALESCE(NULLIF(title_pt,''), title)) NOT LIKE '%melhores modelos%'
    AND LOWER(COALESCE(NULLIF(title_pt,''), title)) NOT LIKE '%cupom%'
    AND LOWER(COALESCE(NULLIF(title_pt,''), title)) NOT LIKE '%promoção%'
    AND LOWER(COALESCE(NULLIF(title_pt,''), title)) NOT LIKE '%acessórios%'
), ranqueadas AS (
  SELECT id,
    ROW_NUMBER() OVER (
      PARTITION BY category
      ORDER BY published_at DESC, chars DESC, id DESC
    ) AS pos
  FROM candidatas WHERE dup_rank = 1
), manter AS (
  SELECT id FROM ranqueadas WHERE pos <= 30
)
UPDATE articles
SET status = 'archived'
WHERE status = 'published'
  AND id NOT IN (SELECT id FROM manter);

-- Conferência: o que sobrou publicado
SELECT category, COUNT(*) AS publicadas
FROM articles WHERE status = 'published'
GROUP BY category;

SELECT status, COUNT(*) AS total FROM articles GROUP BY status;
