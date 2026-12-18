-- Keep multiple Transfer events for the same token within one transaction.
ALTER TABLE "NftTransfer"
ADD COLUMN "eventIndex" INTEGER NOT NULL DEFAULT 0;

WITH ranked_transfers AS (
    SELECT
        "id",
        ROW_NUMBER() OVER (PARTITION BY "txHash" ORDER BY "id")::INTEGER - 1 AS "eventIndex"
    FROM "NftTransfer"
)
UPDATE "NftTransfer" AS transfers
SET "eventIndex" = ranked_transfers."eventIndex"
FROM ranked_transfers
WHERE transfers."id" = ranked_transfers."id";

DROP INDEX IF EXISTS "NftTransfer_txHash_tokenId_key";

CREATE UNIQUE INDEX "NftTransfer_txHash_eventIndex_key"
ON "NftTransfer"("txHash", "eventIndex");
