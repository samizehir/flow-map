-- Removes the sample articles, every flow touching them, their citations and translations,
-- and any reference no other article cites.
-- Remote: npm run clear-samples    Local: npm run clear-samples:local
DELETE FROM flows WHERE source_id IN (SELECT id FROM articles WHERE sample = 1) OR target_id IN (SELECT id FROM articles WHERE sample = 1);
DELETE FROM revisions WHERE article_id IN (SELECT id FROM articles WHERE sample = 1);
DELETE FROM citations WHERE article_id IN (SELECT id FROM articles WHERE sample = 1);
DELETE FROM translations WHERE article_id IN (SELECT id FROM articles WHERE sample = 1);
DELETE FROM articles WHERE sample = 1;
DELETE FROM sources WHERE NOT EXISTS (SELECT 1 FROM citations c WHERE c.source_id = sources.id);
