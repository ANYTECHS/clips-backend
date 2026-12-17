import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { AdminGuard } from '../common/guards/admin.guard';
import { NftCollectionService } from './nft-collection.service';
import { GetCollectionNftsQueryDto } from './dto/nft-collection-query.dto';
import {
  NftCollectionResponseDto,
  NftCollectionTokenResponseDto,
} from './dto/nft-collection.dto';

@ApiTags('NFTs')
@Controller()
export class NftCollectionController {
  constructor(private readonly nftCollectionService: NftCollectionService) {}

  @Get('nft-collections')
  @ApiOperation({
    summary: 'List NFT collections',
    description:
      'Returns supported collection types, collection-specific metadata and configuration, and live minted supply.',
  })
  @ApiOkResponse({ type: NftCollectionResponseDto, isArray: true })
  getCollections(): Promise<NftCollectionResponseDto[]> {
    return this.nftCollectionService.getCollections();
  }

  @Get('nft-collections/:collectionId')
  @ApiOperation({
    summary: 'Get collection metadata and supply',
    description:
      'Returns the metadata and configuration for one collection, including its current live supply.',
  })
  @ApiParam({ name: 'collectionId', example: 'viral-clips' })
  @ApiOkResponse({ type: NftCollectionResponseDto })
  @ApiBadRequestResponse({
    description: 'Malformed or unsupported collection ID',
  })
  @ApiNotFoundResponse({ description: 'Collection not found' })
  getCollection(
    @Param('collectionId') collectionId: string,
  ): Promise<NftCollectionResponseDto> {
    return this.nftCollectionService.getCollection(collectionId);
  }

  @Get('nft-collections/:collectionId/name')
  @ApiOperation({
    summary: 'Get collection name (view)',
    description: 'Returns the configured name for a collection.',
  })
  @ApiParam({ name: 'collectionId', example: 'viral-clips' })
  @ApiOkResponse({ schema: { example: { collectionId: 'viral-clips', name: 'Viral Clips' } } })
  @ApiNotFoundResponse({ description: 'Collection not found' })
  getCollectionName(@Param('collectionId') collectionId: string) {
    return this.nftCollectionService.getCollectionName(collectionId);
  }

  @Get('nft-collections/:collectionId/symbol')
  @ApiOperation({
    summary: 'Get collection symbol (view)',
    description: 'Returns the configured symbol for a collection.',
  })
  @ApiParam({ name: 'collectionId', example: 'viral-clips' })
  @ApiOkResponse({ schema: { example: { collectionId: 'viral-clips', symbol: 'VCLIP' } } })
  @ApiNotFoundResponse({ description: 'Collection not found' })
  getCollectionSymbol(@Param('collectionId') collectionId: string) {
    return this.nftCollectionService.getCollectionSymbol(collectionId);
  }

  @UseGuards(AdminGuard)
  @Patch('admin/nft-collections/:collectionId/name')
  @ApiOperation({
    summary: 'Update collection name (admin)',
    description: 'Updates the stored collection name. Requires admin secret.',
  })
  @ApiHeader({ name: 'x-admin-secret', required: true, description: 'Must match ADMIN_SECRET' })
  @ApiParam({ name: 'collectionId', example: 'viral-clips' })
  @ApiOkResponse({ type: NftCollectionResponseDto })
  @ApiForbiddenResponse({ description: 'Missing or invalid admin secret' })
  updateCollectionName(
    @Param('collectionId') collectionId: string,
    @Body() body: { name: string },
  ) {
    return this.nftCollectionService.updateCollectionName(collectionId, body?.name);
  }

  @UseGuards(AdminGuard)
  @Patch('admin/nft-collections/:collectionId/symbol')
  @ApiOperation({
    summary: 'Update collection symbol (admin)',
    description: 'Updates the stored collection symbol. Requires admin secret.',
  })
  @ApiHeader({ name: 'x-admin-secret', required: true, description: 'Must match ADMIN_SECRET' })
  @ApiParam({ name: 'collectionId', example: 'viral-clips' })
  @ApiOkResponse({ type: NftCollectionResponseDto })
  @ApiForbiddenResponse({ description: 'Missing or invalid admin secret' })
  updateCollectionSymbol(
    @Param('collectionId') collectionId: string,
    @Body() body: { symbol: string },
  ) {
    return this.nftCollectionService.updateCollectionSymbol(collectionId, body?.symbol);
  }

  @Get('nfts')
  @ApiTags('NFTs')
  @ApiOperation({
    summary: 'List minted NFTs, optionally filtered by collection',
    description:
      'Returns live minted tokens. Supply collectionId to restrict results to a supported collection.',
  })
  @ApiQuery({
    name: 'collectionId',
    required: false,
    description: 'Collection slug, for example viral-clips',
    example: 'viral-clips',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    description: 'Maximum results (1-100)',
    example: 50,
  })
  @ApiOkResponse({ type: NftCollectionTokenResponseDto, isArray: true })
  @ApiBadRequestResponse({
    description: 'Malformed or unsupported collection ID',
  })
  getNfts(
    @Query() query: GetCollectionNftsQueryDto,
  ): Promise<NftCollectionTokenResponseDto[]> {
    if (query.collectionId !== undefined && query.collectionId.length === 0) {
      throw new BadRequestException('collectionId cannot be empty');
    }
    return this.nftCollectionService.getNfts(query);
  }
}
