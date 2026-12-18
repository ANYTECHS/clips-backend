-- Track minted NFTs (#1431)
ALTER TABLE "Clip" ADD COLUMN IF NOT EXISTS "mintTxHash" TEXT;
ALTER TABLE "Clip" ADD COLUMN IF NOT EXISTS "mintContractId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Clip_mintTxHash_key" ON "Clip"("mintTxHash");
