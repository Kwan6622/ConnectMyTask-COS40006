-- Requesters are no longer rated: only providers receive ratings.
-- Remove every rating given to a non-provider account and clear their stored average.
DELETE FROM "RATINGS" r
USING "USERS" u
WHERE r."toUserId" = u."id"
  AND UPPER(u."role") <> 'PROVIDER';

UPDATE "USERS"
SET "rating" = 0
WHERE UPPER("role") <> 'PROVIDER'
  AND COALESCE("rating", 0) <> 0;
