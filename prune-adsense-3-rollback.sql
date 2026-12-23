-- O Seu Radar — desfazer a poda (só se precisar)
-- Restaura o status de todas as matérias a partir do backup do passo 2.
UPDATE articles
SET status = (SELECT b.status FROM articles_backup_20261222 b WHERE b.id = articles.id)
WHERE id IN (SELECT id FROM articles_backup_20261222);

SELECT status, COUNT(*) AS total FROM articles GROUP BY status;
