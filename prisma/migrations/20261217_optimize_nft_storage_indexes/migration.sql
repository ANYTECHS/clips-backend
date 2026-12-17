-- Optimize NFT storage/index footprint for large collections (Issue #1475).
-- Remove redundant indexes already covered by unique constraints or composite indexes.

DROP INDEX IF EXISTS "NftMintStatus_clipId_idx";
DROP INDEX IF EXISTS "ClipRoyalty_clipId_idx";
DROP INDEX IF EXISTS "NftTransfer_tokenId_idx";
