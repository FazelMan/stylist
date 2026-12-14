-- ADR 0061: the stylist expert. Understanding a shopper's request is one text answer of the
-- Model Router (capability stylist_parse), run as a job so it has its GenerationTrace (rule 11).
ALTER TYPE "JobType" ADD VALUE 'STYLIST_PARSE';

-- The platform's own tenant: jobs that belong to no seller (the stylist reads every shop) live
-- here with their traces. DRAFT: never public (a SUSPENDED shop still has a «closed» page), no
-- members, no credits (the jobs cost 0). The id is fixed so the API and the worker know it.
INSERT INTO "shops" ("id", "slug", "name", "status", "createdAt")
VALUES ('platform', 'platform-ai', 'پلتفرم (کارهای سیستمی)', 'DRAFT', now())
ON CONFLICT ("id") DO NOTHING;
