import {
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Query,
  Req,
  UseGuards,
  HttpCode,
  HttpStatus,
  Body,
  Post,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiParam,
  ApiQuery,
  ApiBadRequestResponse,
  ApiUnauthorizedResponse,
  ApiNotFoundResponse,
  ApiInternalServerErrorResponse,
  ApiConflictResponse,
  ApiOkResponse,
  ApiBody,
  ApiForbiddenResponse,
  ApiTooManyRequestsResponse,
  ApiBadGatewayResponse,
  ApiServiceUnavailableResponse,
  ApiExtraModels,
  getSchemaPath,
} from '@nestjs/swagger';
import { API_ERROR_SCHEMA } from '../common/dtos';
import { Throttle } from '@nestjs/throttler';
import { Auth } from '../auth/decorators/auth.decorator';
import { WalletsService, DisconnectResult } from './wallets.service';
import { WalletBalanceService } from './wallet-balance.service';
import {
  CreateWalletConnectionDto,
  WalletConnectionResponseDto,
  WalletDisconnectResponseDto,
} from './dto/connect-wallet.dto';
import { WalletBalanceResponseDto } from './dto/wallet-balance-response.dto';
import { DEFAULT_CHAIN, SUPPORTED_CHAINS } from './chain.constants';
import { WalletNftsQueryDto } from './dto/wallet-nfts-query.dto';
import { WalletOwnershipGuard } from './guards/wallet-ownership.guard';
import { NftOwnershipService } from '../nft/nft-ownership.service';
import { ParseStellarAddressPipe } from '../common/pipes';

interface AuthRequest extends Request {
  user: { userId: number; email: string | null };
}

@ApiTags('Wallets')
@ApiExtraModels(WalletBalanceResponseDto)
@ApiBearerAuth('access-token')
@ApiUnauthorizedResponse({ description: 'Unauthorized', schema: API_ERROR_SCHEMA })
@ApiInternalServerErrorResponse({ description: 'Internal server error', schema: API_ERROR_SCHEMA })
@Controller('wallets')
@Auth()
export class WalletsController {
  constructor(
    private readonly walletsService: WalletsService,
    private readonly walletBalanceService: WalletBalanceService,
    private readonly nftOwnershipService: NftOwnershipService,
  ) {}

  @Get('chains/supported')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List supported wallet chains',
    description:
      'Returns the supported blockchain networks for wallet connections. ' +
      'Use this to drive client chain selection and validation.',
  })
  @ApiResponse({
    status: 200,
    description: 'Supported chains',
    schema: {
      type: 'object',
      properties: {
        chains: {
          type: 'array',
          items: { type: 'string', enum: [...SUPPORTED_CHAINS] },
          example: [...SUPPORTED_CHAINS],
        },
        defaultChain: { type: 'string', example: DEFAULT_CHAIN },
      },
    },
  })
  getSupportedChains() {
    return { chains: [...SUPPORTED_CHAINS], defaultChain: DEFAULT_CHAIN };
  }

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List all wallets for the authenticated user',
    description:
      'Returns all active (non-deleted) wallets belonging to the current user. ' +
      'Wallet addresses are partially masked for privacy. ' +
      'Each wallet includes its chain (stellar | solana | base) and provider type.',
  })
  @ApiResponse({
    status: 200,
    description: 'List of wallets',
    schema: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'number' },
          address: { type: 'string', example: 'GABF...KJ93XD' },
          chain: { type: 'string', enum: [...SUPPORTED_CHAINS] },
          type: { type: 'string', example: 'freighter' },
          connectedAt: { type: 'string', format: 'date-time' },
        },
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async listWallets(@Req() req: AuthRequest) {
    return this.walletsService.listWallets(req.user.userId);
  }

  @Get(':id')
  @UseGuards(WalletOwnershipGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get a single wallet by ID',
    description:
      'Returns details of a specific wallet. The wallet must belong to the authenticated user. ' +
      'Includes chain information (stellar | solana | base) and provider type.',
  })
  @ApiParam({ name: 'id', description: 'Wallet ID', type: 'number' })
  @ApiOkResponse({
    description: 'Wallet details',
    type: WalletConnectionResponseDto,
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiNotFoundResponse({ description: 'Wallet not found' })
  async getWallet(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthRequest,
  ) {
    return this.walletsService.getWalletById(id, req.user.userId);
  }

  @Get(':id/balance')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @UseGuards(WalletOwnershipGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get wallet XLM balance',
    description:
      'Returns the current native XLM balance for the specified wallet and a warning flag when funds are below the 2 XLM threshold that may cause NFT mint failures. ' +
      'Queries the Horizon server for the currently configured Stellar network (testnet or public/mainnet, per STELLAR_NETWORK).',
  })
  @ApiParam({ name: 'id', description: 'Wallet ID', type: 'number' })
  @ApiOkResponse({
    description: 'Balance retrieved successfully',
    type: WalletBalanceResponseDto,
    content: {
      'application/json': {
        schema: { $ref: getSchemaPath(WalletBalanceResponseDto) },
        examples: {
          sufficientBalance: {
            summary: 'Balance above the 2 XLM threshold',
            value: { balance: 5.2, warning: false },
          },
          lowBalanceWarning: {
            summary: 'Balance below the 2 XLM threshold — may cause mint failures',
            value: { balance: 0.5, warning: true },
          },
        },
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Invalid wallet address stored on record or non-Stellar wallet chain',
    schema: API_ERROR_SCHEMA,
  })
  @ApiUnauthorizedResponse({
    description: 'Unauthorized',
    schema: API_ERROR_SCHEMA,
  })
  @ApiNotFoundResponse({
    description: 'Wallet not found or Stellar account does not exist on Horizon',
    schema: API_ERROR_SCHEMA,
  })
  @ApiTooManyRequestsResponse({
    description: 'Too many requests — rate limit exceeded',
    schema: API_ERROR_SCHEMA,
  })
  @ApiBadGatewayResponse({
    description: 'Horizon network request failed',
    schema: API_ERROR_SCHEMA,
  })
  @ApiServiceUnavailableResponse({
    description: 'Horizon service temporarily unavailable (circuit breaker open)',
    schema: API_ERROR_SCHEMA,
  })
  async getBalance(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthRequest,
  ): Promise<WalletBalanceResponseDto> {
    return this.walletBalanceService.getBalance(id, req.user.userId);
  }

  @Delete(':id')
  @Throttle({ walletDisconnect: { limit: 10, ttl: 60000 } })
  @UseGuards(WalletOwnershipGuard)
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Disconnect wallet',
    description:
      'Disconnects a wallet owned by the authenticated user by soft-deleting it (sets `deletedAt`). ' +
      'Requires a Bearer JWT in the `Authorization` header. ' +
      'Ownership is verified before any change: wallets that do not exist or belong to another user return 404. ' +
      'The request is rejected with 409 if the wallet is already disconnected, has payouts that are still ' +
      'pending/approved/processing, or if NFTs are still minting or minted on the account. ' +
      'Rate limited to 10 requests per minute.',
  })
  @ApiParam({
    name: 'id',
    description: 'ID of the wallet to disconnect (positive integer)',
    type: 'number',
    example: 1,
  })
  @ApiOkResponse({
    description: 'Wallet disconnected successfully',
    type: WalletDisconnectResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Wallet ID is not a positive integer',
    schema: API_ERROR_SCHEMA,
  })
  @ApiUnauthorizedResponse({
    description: 'Missing or invalid Bearer token',
    schema: API_ERROR_SCHEMA,
  })
  @ApiForbiddenResponse({
    description: 'Authenticated user is not allowed to access this wallet',
    schema: API_ERROR_SCHEMA,
  })
  @ApiNotFoundResponse({
    description: 'Wallet not found or belongs to another user',
    schema: API_ERROR_SCHEMA,
  })
  @ApiConflictResponse({
    description:
      'Wallet is already disconnected, has pending payouts, or has active NFTs',
    schema: API_ERROR_SCHEMA,
  })
  @ApiTooManyRequestsResponse({
    description: 'Too many disconnect requests — limit is 10 per minute',
    schema: API_ERROR_SCHEMA,
  })
  async disconnect(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthRequest,
  ): Promise<DisconnectResult> {
    return this.walletsService.disconnect(id, req.user.userId);
  }

  @Post('connect')
  @Throttle({ walletConnect: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary: 'Connect wallet',
    description:
      'Connect or update a wallet for the authenticated user. ' +
      'Supports Stellar (freighter, lobstr, albedo), Solana (phantom, solflare, backpack), ' +
      'and Base/EVM (metamask, coinbase, walletconnect) wallets. ' +
      'If the wallet is already connected to this user, it is re-activated; ' +
      'a wallet owned by another user is rejected. ' +
      'Wallet authentication: the client signs `signedMessage` with the wallet key and the server ' +
      'verifies `signature` against `publicKey` before linking. EVM wallets (MetaMask, Coinbase, ' +
      'WalletConnect — including BNB Smart Chain accounts) use the `base` chain value. ' +
      'Requires a Bearer JWT.',
  })
  @ApiBody({
    type: CreateWalletConnectionDto,
    examples: {
      stellar: {
        summary: 'Connect a Stellar wallet',
        value: {
          address: 'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3',
          chain: 'stellar',
          type: 'freighter',
          publicKey: 'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3',
          signature: 'base64-encoded-ed25519-signature',
          signedMessage: 'ClipCash wallet verification: 1727222400',
        },
      },
      solana: {
        summary: 'Connect a Solana wallet',
        value: {
          address: '7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV1',
          chain: 'solana',
          type: 'phantom',
          publicKey: '7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV1',
          signature: 'base64-encoded-signature',
          signedMessage: 'ClipCash wallet verification: 1727222400',
        },
      },
      evm: {
        summary: 'Connect an EVM / Base wallet',
        value: {
          address: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
          chain: 'base',
          type: 'metamask',
          publicKey: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
          signature: '0x-hex-encoded-signature',
          signedMessage: 'ClipCash wallet verification: 1727222400',
        },
      },
    },
  })
  @ApiOkResponse({
    description: 'Wallet connected successfully',
    type: WalletConnectionResponseDto,
  })
  @ApiConflictResponse({
    description: 'Wallet is already connected to another user',
  })
  @ApiBadRequestResponse({
    description: 'Invalid wallet data or signature verification failed',
    schema: {
      example: {
        statusCode: 400,
        message: 'Validation failed',
        error: 'Bad Request',
        details: [
          {
            field: 'type',
            errors: [
              'type must be one of the following values: freighter, lobstr, albedo, ...',
            ],
          },
        ],
      },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Unauthorized — Bearer JWT required',
  })
  @HttpCode(HttpStatus.OK)
  async connect(
    @Req() req: AuthRequest,
    @Body() dto: CreateWalletConnectionDto,
  ) {
    return this.walletsService.connect(req.user.userId, dto);
  }

  /**
   * GET /wallets/:address/nfts
   * Returns all token IDs owned by the given Stellar wallet address,
   * with optional pagination (Issue #673).
   */
  @Get(':address/nfts')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List NFT token IDs owned by a Stellar wallet address (Issue #673)',
    description:
      'Returns all token IDs currently owned by the specified Stellar wallet address. ' +
      'Supports pagination via `page` and `limit` query parameters. ' +
      'Large collections are handled safely via result-size limits (max 100 per page). ' +
      'Authentication is not required — the address is the lookup key.',
  })
  @ApiParam({
    name: 'address',
    description: '56-character Stellar G... wallet address',
    example: 'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3',
  })
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    description: 'Page number (1-based, default: 1)',
    example: 1,
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description: 'Results per page (max 100, default: 20)',
    example: 20,
  })
  @ApiOkResponse({
    description: 'Paginated list of NFT token IDs owned by the wallet',
    schema: {
      type: 'object',
      properties: {
        address: {
          type: 'string',
          example: 'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3',
        },
        tokenIds: {
          type: 'array',
          items: { type: 'number' },
          example: [42, 51, 99],
        },
        total: {
          type: 'number',
          description: 'Total number of tokens owned by this wallet',
          example: 3,
        },
        page: { type: 'number', example: 1 },
        limit: { type: 'number', example: 20 },
        hasNextPage: {
          type: 'boolean',
          description: 'True when there are more pages available',
          example: false,
        },
      },
    },
  })
  @ApiBadRequestResponse({ description: 'Invalid Stellar wallet address — must be a 56-character G... address' })
  async getWalletNfts(
    @Param('address', ParseStellarAddressPipe) address: string,
    @Query() query: WalletNftsQueryDto,
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const allTokenIds = await this.nftOwnershipService.getWalletTokenIds(address);
    const total = allTokenIds.length;

    // Apply pagination
    const start = (page - 1) * limit;
    const end = start + limit;
    const tokenIds = allTokenIds.slice(start, end);
    const hasNextPage = end < total;

    return {
      address,
      tokenIds,
      total,
      page,
      limit,
      hasNextPage,
    };
  }
}