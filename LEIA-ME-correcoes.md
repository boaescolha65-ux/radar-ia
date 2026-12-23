# Correções AdSense — O Seu Radar

## Como aplicar
Opção A (recomendada): no seu computador, dentro da pasta do repositório radar-ia:
  git apply oseuradar-correcoes-adsense.patch
  git add -A && git commit -m "Correcoes AdSense: SSR, sobre/autor, volume editorial" && git push

Opção B: copie os arquivos deste zip por cima dos atuais no repositório (mantendo as pastas), commit e push pelo GitHub.

Depois do push, confira: oseuradar.com.br/sobre, oseuradar.com.br/autor/cezar-pessoa,
uma matéria qualquer (o texto deve aparecer mesmo com JavaScript desligado) e oseuradar.com.br/ads.txt.

Atenção: news-generator.js e article-quality.js rodam no Worker (radar-ia-api).
Se o deploy do Worker é separado do Pages, faça o deploy dele também, senão o
limite de 6 matérias/dia e a seção "Análise do O Seu Radar" não entram em vigor.

## O que mudou
- functions/noticia/[slug].js (novo): matéria renderizada no servidor — título,
  meta, canonical, JSON-LD e texto completo no HTML inicial; notícia inexistente = 404 + noindex.
- sobre.html + autor-cezar-pessoa.html (novos): página Sobre real e página do editor,
  linkadas no byline, no rodapé e no schema NewsArticle (autor = pessoa).
- index.html: textos que enfatizavam automação em escala reescritos; crédito de
  imagem da fonte; negrito Markdown renderizado; og:image.
- functions/index.js: fim do "Notícias novas a cada 15 min".
- ads.txt: só o seu pub-1493087992822593 (removidas 25 linhas de terceiros).
- news-generator.js: teto de 100 -> 6 matérias/dia, 1 por execução, duplicidade
  mais rígida (0,76 -> 0,62) e seção obrigatória "Análise do O Seu Radar".
- article-quality.js: validação reprova matéria sem a seção de análise original.
- Testes: 6/6 passando (node --test tests/article-quality.test.mjs).

## O que o código NÃO resolve sozinho
A reprovação é principalmente editorial. Antes de pedir nova revisão:
1. Tire do ar ou deixe fora do índice a massa de matérias reescritas/duplicadas,
   mantendo um acervo enxuto das melhores, revisadas.
2. Publique conteúdo original (guias/análises, ex.: a partir dos roteiros do canal).
3. Espere a reindexação (Search Console: solicitar indexação da home, /sobre e
   de algumas matérias) antes de reenviar ao AdSense.

## Poda do acervo (SQL no D1 radar-ia-db)
1. prune-adsense-1-preview.sql — só leitura: mostra quantas ficam (até 30 por
   categoria = 60) e a lista. Confira antes de aplicar.
2. prune-adsense-2-apply.sql — faz backup (articles_backup_20261222) e arquiva
   o resto (status 'archived': sai da home, da API e do sitemap; nada é apagado).
3. prune-adsense-3-rollback.sql — desfaz, se precisar.
Cron do Worker: de 15 em 15 min para 2x/dia (12h e 18h UTC = 9h e 15h de Brasília).

## Guias originais (novos)
- /guias — página índice dos guias (linkada no menu e no rodapé)
- /guias/identificar-conteudo-gerado-por-ia
- /guias/golpes-com-ia
- /guias/privacidade-ao-usar-ia
- /guias/como-pedir-bem-para-uma-ia
- /guias/rotulagem-de-ia-brasil-e-europa
Todos com byline do editor, schema Article e entrada no sitemap (Worker).
Revise os textos antes de publicar: são a sua voz editorial.
