import { Injectable } from '@nestjs/common';
import { NftMetadata } from './ipfs-upload.service';
import { RoyaltyConfigurationService } from './royalty-configuration.service';

export interface ClipData {
  id: number;
  title: string | null;
  caption: string | null;
  clipUrl: string;
  thumbnail: string | null;
  duration: number;
  viralityScore: number | null;
  createdAt: Date;
  royaltyBps: number;
  royaltyRecipient?: string | null;
  /** Clip hashtags / tags */
  tags?: string[];
  /** Platforms the clip has been or will be posted to */
  platforms?: string[];
  /** Original video duration in seconds (the source video this clip was cut from) */
  originalVideoDuration?: number;
  /** Username / handle of the clip creator */
  creatorHandle?: string;
  /** Collection branding and metadata associated with this NFT */
  collection?: {
    collectionId: string;
    name: string;
    type: string;
    metadata: Record<string, unknown>;
  };
}

export function collectClipPlatforms(
  sourcePlatform: string | null | undefined,
  clipPosts: { platform: string }[] = [],
): string[] {
  return [
    ...new Set(
      [sourcePlatform, ...clipPosts.map((post) => post.platform)]
        .map((platform) => platform?.trim())
        .filter((platform): platform is string => Boolean(platform)),
    ),
  ];
}

/** Result of building metadata plus uploading it to IPFS */
export interface MetadataUploadResult {
  metadata: NftMetadata;
  cid: string;
  metadataUri: string;
  clipId: number;
}

/** Preview response wraps metadata with a flag indicating it has not been uploaded yet */
export interface MetadataPreviewResult {
  metadata: NftMetadata;
  preview: true;
  clipId: number;
}

/**
 * Builds and manages the NFT metadata JSON (OpenSea-compatible) for a given
 * clip before it is uploaded to IPFS.
 *
 * Closes #862 — centralises all metadata JSON generation including:
 * - Standard NFT fields (name, description, image, animation_url)
 * - Rich attributes (duration, virality, tags, platforms, royalty)
 * - Royalty information (bps, percent, recipient, asset)
 * - Preview endpoint support
 * - Upload result attachment
 */
@Injectable()
export class NftMetadataService {
  constructor(
    private readonly royaltyConfigurationService: RoyaltyConfigurationService,
  ) {}

  /**
   * Generate an NFT metadata object from clip data.
   * Follows the ERC-721 / OpenSea metadata standard so it is compatible
   * with wallets, explorers, and marketplaces.
   */
  build(clip: ClipData): NftMetadata {
    const royaltyBps = clip.royaltyBps;
    const royaltyRecipient = clip.royaltyRecipient?.trim() || undefined;
    const asset = this.royaltyConfigurationService.getRoyaltyAsset();

    const attributes = [
      { trait_type: 'Clip Duration', value: clip.duration },
      { trait_type: 'Virality Score', value: clip.viralityScore ?? 0 },
      { trait_type: 'Creation Date', value: clip.createdAt.toISOString() },
      { trait_type: 'Royalty BPS', value: royaltyBps },
      { trait_type: 'Royalty Percent', value: royaltyBps / 100 },
      { trait_type: 'Platform', value: 'ClipCash' },
    ];

    if (
      clip.originalVideoDuration !== undefined &&
      clip.originalVideoDuration !== null
    ) {
      attributes.push({
        trait_type: 'Original Video Duration',
        value: clip.originalVideoDuration,
      });
    }

    if (clip.creatorHandle) {
      attributes.push({ trait_type: 'Creator', value: clip.creatorHandle });
    }

    if (clip.tags && clip.tags.length > 0) {
      attributes.push({ trait_type: 'Tags', value: clip.tags.join(', ') });
      attributes.push({ trait_type: 'Tag Count', value: clip.tags.length });
    }

    if (clip.platforms && clip.platforms.length > 0) {
      attributes.push({
        trait_type: 'Posted Platforms',
        value: clip.platforms.join(', '),
      });
      attributes.push({
        trait_type: 'Platform Count',
        value: clip.platforms.length,
      });
    }

    if (clip.collection) {
      attributes.push({
        trait_type: 'Collection',
        value: clip.collection.name,
      });
      attributes.push({
        trait_type: 'Collection Type',
        value: clip.collection.type,
      });
    }

    return {
      name: clip.title?.trim() || `Clip #${clip.id}`,
      description:
        clip.caption?.trim() ||
        `ClipCash generated clip ${clip.id}. Ownable, shareable, and royalty-enabled clip metadata.`,
      image: clip.thumbnail ?? clip.clipUrl,
      animation_url: clip.clipUrl,
      external_url: `https://clipcash.app/clips/${clip.id}`,
      attributes,
      ...(clip.collection
        ? {
            collection: {
              name: clip.collection.name,
              family: 'ClipCash',
              collectionId: clip.collection.collectionId,
              type: clip.collection.type,
              metadata: clip.collection.metadata,
            },
          }
        : {}),
      seller_fee_basis_points: royaltyBps,
      ...(royaltyRecipient ? { fee_recipient: royaltyRecipient } : {}),
      royalty: {
        bps: royaltyBps,
        percent: royaltyBps / 100,
        ...(royaltyRecipient ? { recipient: royaltyRecipient } : {}),
        asset: asset.code,
        ...(asset.contractId ? { assetContractId: asset.contractId } : {}),
      },
      duration: clip.duration,
      viralityScore: clip.viralityScore ?? 0,
      originalDuration: clip.originalVideoDuration ?? clip.duration,
      createdAt: clip.createdAt.toISOString(),
      platforms: clip.platforms ?? [],
      thumbnail: clip.thumbnail ?? clip.clipUrl,
    };
  }

  /**
   * Build a metadata preview for a clip without uploading to IPFS.
   * Useful for the GET /nfts/:id/metadata-preview endpoint.
   *
   * Closes #862 — document metadata preview endpoint.
   */
  buildPreview(clip: ClipData): MetadataPreviewResult {
    return {
      metadata: this.build(clip),
      preview: true,
      clipId: clip.id,
    };
  }

  /**
   * Attach an upload result (CID + URI) to a metadata object.
   * Called by NftMintService after uploading to IPFS.
   *
   * Closes #862 — document metadata upload response containing IPFS CID/URI.
   */
  attachUploadResult(
    clip: ClipData,
    cid: string,
    metadataUri: string,
  ): MetadataUploadResult {
    return {
      metadata: this.build(clip),
      cid,
      metadataUri,
      clipId: clip.id,
    };
  }
}
