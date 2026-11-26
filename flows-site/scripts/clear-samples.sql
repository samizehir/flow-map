-- Removes the sample articles and every flow touching them.
-- Remote: npm run clear-samples    Local: npm run clear-samples:local
DELETE FROM flows WHERE source_id IN (SELECT id FROM articles WHERE sample = 1) OR target_id IN (SELECT id FROM articles WHERE sample = 1);
DELETE FROM revisions WHERE article_id IN (SELECT id FROM articles WHERE sample = 1);
DELETE FROM articles WHERE sample = 1;
