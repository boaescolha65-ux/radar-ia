-- O Seu Radar — poda do acervo para o AdSense (passo 1: só leitura)
-- Rode no D1 (radar-ia-db) e confira os números ANTES de aplicar o passo 2.
-- Critério de permanência: até 30 matérias por categoria, entre as publicadas
-- com corpo substancial, fonte e imagem, sem título duplicado e sem cara de
-- lista promocional/comercial. Todo o resto sai do ar (status 'archived'),
-- sem apagar nada.

-- 1) Quantas estão publicadas hoje, por categoria
SELECT category, COUNT(*) AS publicadas
FROM articles WHERE status = 'published'
GROUP BY category;

-- 2) Quantas ficariam e quantas sairiam
WITH candidatas AS (
  SELECT *,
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
  SELECT *,
    ROW_NUMBER() OVER (
      PARTITION BY category
      ORDER BY published_at DESC, LENGTH(TRIM(COALESCE(NULLIF(body_pt,''), body, ''))) DESC, id DESC
    ) AS pos
  FROM candidatas WHERE dup_rank = 1
)
SELECT
  (SELECT COUNT(*) FROM articles WHERE status = 'published') AS publicadas_hoje,
  COUNT(*) AS ficariam,
  (SELECT COUNT(*) FROM articles WHERE status = 'published') - COUNT(*) AS sairiam
FROM ranqueadas WHERE pos <= 30;

-- 3) Lista das que FICARIAM (revise uma a uma; são as candidatas a ganhar
--    a seção "Análise do O Seu Radar" antes da nova revisão do AdSense)
WITH candidatas AS (
  SELECT *,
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
  SELECT *,
    ROW_NUMBER() OVER (
      PARTITION BY category
      ORDER BY published_at DESC, LENGTH(TRIM(COALESCE(NULLIF(body_pt,''), body, ''))) DESC, id DESC
    ) AS pos
  FROM candidatas WHERE dup_rank = 1
)
SELECT id, category, COALESCE(NULLIF(title_pt,''), title) AS titulo,
       source_name, published_at,
       LENGTH(TRIM(COALESCE(NULLIF(body_pt,''), body, ''))) AS caracteres
FROM ranqueadas WHERE pos <= 30
ORDER BY category, published_at DESC;
