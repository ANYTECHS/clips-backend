import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiExtraModels,
  ApiForbiddenResponse,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import { ApiStandardErrors } from '../common/decorators/api-standard-errors.decorator';
import { Request, Response } from 'express';
import { Auth } from '../auth/decorators/auth.decorator';
import { CreatePayoutDto } from './dto/request-payout.dto';
import { InitiateStellarPayoutDto } from './dto/initiate-stellar-payout.dto';
import { CreatePayoutRequestDto } from './dto/create-payout-request.dto';
import { PartialPayoutRequestDto } from './dto/partial-payout-request.dto';
import { ListPayoutsQueryDto } from './dto/list-payouts-query.dto';
import { PayoutReceiptDto } from './dto/receipt-responses.dto';
import {
  FeePreviewResponseDto,
  PayoutOnChainStatusResponseDto,
  PayoutProcessResponseDto,
  PayoutResponseDto,
  StellarPayoutInitiationResponseDto,
} from './dto/payout-responses.dto';
import {
  PayoutRequestResponseDto,
  SplitPayoutRequestResponseDto,
} from './dto/payout-request-response.dto';

import { PayoutsService } from './payouts.service';
import { BalanceService } from './balance.service';
import { FeeService } from './fee.service';
import { PayoutExportService } from './payout-export.service';
import { PaginatedResponseDto } from '../common/dtos/api-response.dto';

import { API_ERROR_SCHEMA } from '../common/dtos';
import { ValidationErrorResponseDto } from '../common/dtos/validation-error-response.dto';
import {
  PAYOUT_STATUS_SWAGGER_DESCRIPTION,
  PAYOUT_STATUS_VALUES,
} from './payouts.constants';

interface RequestWithUser extends Request {
  user: { userId: number };
}

const validationErrorSchema = API_ERROR_SCHEMA;

const payoutError = (statusCode: number, error: string, message: string) => ({
  value: { statusCode, message, error },
});

@ApiTags('payout')
@ApiExtraModels(ValidationErrorResponseDto)
@ApiBearerAuth('access-token')
@ApiStandardErrors()
@ApiUnauthorizedResponse({ description: 'Unauthorized', schema: API_ERROR_SCHEMA })
@ApiInternalServerErrorResponse({ description: 'Internal server error', schema: API_ERROR_SCHEMA })
@Controller('payouts')
@Auth()
export class PayoutsController {
  constructor(
    private readonly payoutsService: PayoutsService,
    private readonly balanceService: BalanceService,
    private readonly feeService: FeeService,
    private readonly payoutExportService: PayoutExportService,
  ) {}

  @Get('balance')
  @ApiOperation({
    summary: 'Get available balance for payout',
    description:
      'Returns the available balance that can be withdrawn. ' +
      'Formula: Total Earnings - Total Paid Out - Total Pending Payouts.',
  })
  @ApiResponse({
    status: 200,
    description: 'Available balance information',
    schema: {
      type: 'object',
      properties: {
        totalEarnings: { type: 'number', example: 500 },
        totalPaidOut: { type: 'number', example: 100 },
        totalPending: { type: 'number', example: 50 },
        availableBalance: { type: 'number', example: 350 },
      },
    },
  })
  async getBalance(@Req() req: RequestWithUser) {
    return this.balanceService.getAvailableBalance(req.user.userId);
  }

  @Get('fees/preview')
  @ApiOperation({
    summary: 'Preview payout fee before confirmation',
    description:
      'Calculates the platform/withdrawal fee for a given amount and payout method ' +
      'without creating a payout. Fees differ by method (fixed, percentage, or combined). ' +
      'Net payout is always amount − fee and is never negative.',
  })
  @ApiQuery({
    name: 'amount',
    required: true,
    type: Number,
    example: 100,
    description: 'Gross payout amount',
  })
  @ApiQuery({
    name: 'method',
    required: true,
    example: 'stellar',
    description: 'Payout method used to look up fee configuration',
  })
  @ApiQuery({
    name: 'currency',
    required: false,
    example: 'USD',
    description: 'Currency code (default USD)',
  })
  @ApiResponse({
    status: 200,
    description: 'Fee breakdown',
    type: FeePreviewResponseDto,
    schema: {
      example: { amount: 100, fee: 2, netAmount: 98, currency: 'USD' },
    },
  })
  @ApiBadRequestResponse({
    description: 'Invalid amount or fee would produce a non-positive net payout',
  })
  async previewFee(
    @Query('amount') amount: string,
    @Query('method') method: string,
    @Query('currency') currency?: string,
  ) {
    return this.feeService.previewFee(
      parseFloat(amount),
      method,
      currency ?? 'USD',
    );
  }

  @Get('export')
  @ApiOperation({
    summary: 'Export payout history as CSV or PDF',
    description:
      'Downloads the authenticated user\'s payout history. ' +
      'Includes status, amount, currency, payout method, fee, net amount, ' +
      'and transaction ID when available. Only the caller\'s payouts are included.',
  })
  @ApiQuery({
    name: 'format',
    required: true,
    enum: ['csv', 'pdf'],
    description: 'Export file format',
    example: 'csv',
  })
  @ApiQuery({
    name: 'startDate',
    required: false,
    description: 'Inclusive start date (ISO 8601)',
    example: '2026-01-01',
  })
  @ApiQuery({
    name: 'endDate',
    required: false,
    description: 'Inclusive end date (ISO 8601)',
    example: '2026-12-31',
  })
  @ApiResponse({
    status: 200,
    description: 'Exported payout file (CSV or PDF binary)',
    content: {
      'text/csv': { schema: { type: 'string', format: 'binary' } },
      'application/pdf': { schema: { type: 'string', format: 'binary' } },
    },
  })
  @ApiBadRequestResponse({
    description: 'Invalid format or date filter',
    schema: {
      example: {
        statusCode: 400,
        message: 'Invalid export format "xlsx". Supported formats: csv, pdf',
        error: 'Bad Request',
      },
    },
  })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  async exportPayouts(
    @Req() req: RequestWithUser,
    @Query('format') format: string,
    @Query('startDate') startDate: string | undefined,
    @Query('endDate') endDate: string | undefined,
    @Res({ passthrough: false }) res: Response,
  ): Promise<void> {
    const result = await this.payoutExportService.exportPayouts(req.user.userId, {
      format: format as 'csv' | 'pdf',
      startDate,
      endDate,
    });

    res.set({
      'Content-Type': result.contentType,
      'Content-Disposition': `attachment; filename="${result.filename}"`,
    });
    res.send(result.body);
  }

  @Post('request-partial')
  @ApiOperation({
    summary: 'Request a partial payout (withdraw specific amount)',
    description:
      'Request to withdraw a specific amount up to the available balance. ' +
      'Amount must be positive and not exceed available balance. ' +
      'Payout status is determined by amount: ' +
      'below approval threshold → approved, above → under_review.',
  })
  @ApiBody({
    type: PartialPayoutRequestDto,
    examples: {
      stellarPartial: {
        summary: 'Withdraw $200 to Stellar wallet',
        value: {
          amount: 200,
          walletId: 1,
          reason: 'Monthly withdrawal',
        },
      },
      bankTransfer: {
        summary: 'Withdraw $150 via bank transfer',
        value: {
          amount: 150,
          payoutMethodId: 1,
          reason: 'Quarterly payout',
        },
      },
    },
  })
  @ApiResponse({
    status: 201,
    description: 'Partial payout request created successfully',
    type: PayoutResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Amount below minimum or above maximum for USD',
    content: {
      'application/json': {
        examples: {
          belowMinimum: payoutError(
            400,
            'Bad Request',
            'Minimum payout for USD is 5. Requested amount: 3.',
          ),
          aboveMaximum: payoutError(
            400,
            'Bad Request',
            'Maximum payout for USD is 10000. Requested amount: 12000.',
          ),
        },
      },
    },
  })
  @ApiBadRequestResponse({
    description:
      'Invalid amount, insufficient balance, or validation failed',
    schema: {
      example: {
        statusCode: 400,
        message:
          'Requested amount $300 exceeds available balance $250. ' +
          'Total earnings: $500, Total paid out: $100, Pending payouts: $150.',
        error: 'Bad Request',
      },
    },
  })
  async requestPartialPayout(
    @Req() req: RequestWithUser,
    @Body() dto: PartialPayoutRequestDto,
  ) {
    // Validate amount first
    await this.balanceService.validatePayoutAmount(
      req.user.userId,
      dto.amount,
    );

    // Reserve balance atomically
    const payoutId = await this.balanceService.reserveBalance(
      req.user.userId,
      dto.amount,
      dto.payoutMethodId,
      dto.walletId,
    );

    // Return created payout
    return this.payoutsService.getPayoutById(req.user.userId, payoutId);
  }

  @Post('request')
  @ApiOperation({
    summary: 'Request a payout with specified amount and method (single or split)',
    description:
      'Initiates a creator payout. Requires JWT. Validates amount, currency, and method; ' +
      'checks available balance and the minimum and maximum payout thresholds (default 5 USD equivalent). ' +
      'Optionally accepts a `destinations` array to split the payout between fiat and Stellar ' +
      '(percentages must sum to 100). Creates one or more Payout rows with initial status ' +
      'inside a database transaction. Duplicate open requests are rejected with 409 Conflict.',
  })
  @ApiBody({
    type: CreatePayoutRequestDto,
    examples: {
      stellar: {
        summary: 'Single Stellar payout',
        value: { amount: 50, currency: 'USD', method: 'stellar' },
      },
      fiatSingle: {
        summary: 'Single fiat payout',
        value: { amount: 75, currency: 'USD', method: 'fiat' },
      },
      split: {
        summary: 'Split 70% fiat / 30% Stellar',
        value: {
          amount: 100,
          currency: 'USD',
          destinations: [
            { method: 'fiat', percentage: 70 },
            { method: 'stellar', percentage: 30 },
          ],
        },
      },
      bankTransfer: {
        summary: 'Bank transfer payout request',
        value: { amount: 250, currency: 'USD', method: 'fiat' },
      },
    },
  })
  @ApiResponse({
    status: 201,
    description: 'Pending payout request created successfully',
    type: PayoutRequestResponseDto,
    schema: {
      examples: {
        single: {
          summary: 'Single destination',
          value: { payoutId: 'payout_123', status: 'pending' },
        },
        split: {
          summary: 'Split destinations',
          value: {
            payouts: [
              { payoutId: 'payout_124', status: 'pending', method: 'fiat', amount: 70 },
              { payoutId: 'payout_125', status: 'pending', method: 'stellar', amount: 30 },
            ],
            totalAmount: 100,
            currency: 'USD',
          },
        },
      },
    },
  })
  @ApiBadRequestResponse({
    description:
      'Request failed validation: malformed body, amount below the minimum or above the maximum payout, ' +
      'insufficient balance, invalid split destinations, or no Stellar wallet / default payout method configured.',
    content: {
      'application/json': {
        schema: {
          oneOf: [
            { $ref: getSchemaPath(ValidationErrorResponseDto) },
            validationErrorSchema,
          ],
        },
        examples: {
          dtoValidation: {
            summary: 'Malformed body',
            value: {
              statusCode: 400,
              message: 'Validation failed',
              error: 'Bad Request',
              details: [
                {
                  field: 'amount',
                  errors: ['amount must be a valid number'],
                },
              ],
            },
          },
          belowMinimum: {
            summary: 'Below minimum payout',
            ...payoutError(400, 'Bad Request', 'Minimum payout amount is 5 USD equivalent. Requested: 3 USD.'),
          },
          aboveMaximum: {
            summary: 'Above per-currency maximum',
            ...payoutError(400, 'Bad Request', 'Maximum payout for USD is 10000. Requested amount: 12000.'),
          },
          insufficientBalance: {
            summary: 'Insufficient balance',
            ...payoutError(400, 'Bad Request', 'Insufficient balance. Available: 80 USD'),
          },
          invalidSplit: {
            summary: 'Invalid split percentages',
            ...payoutError(400, 'Bad Request', 'Destination percentages must sum to 100. Received: 90'),
          },
          noWallet: {
            summary: 'No Stellar wallet connected',
            ...payoutError(400, 'Bad Request', 'No active Stellar wallet found. Please connect a wallet first.'),
          },
          noPayoutMethod: {
            summary: 'No default payout method',
            ...payoutError(400, 'Bad Request', 'No default payout method found. Please add a payout method first.'),
          },
        },
      },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Unauthorized — missing or invalid bearer token',
    schema: API_ERROR_SCHEMA,
  })
  @ApiConflictResponse({
    description: 'The user already has an open payout (pending, pending_review, pending_approval, approved or processing)',
    content: {
      'application/json': {
        schema: validationErrorSchema,
        example: {
          statusCode: 409,
          message: 'A payout request is already pending for this user',
          error: 'Conflict',
        },
      },
    },
  })

  async requestPayout(
    @Req() req: RequestWithUser,
    @Body() dto: CreatePayoutRequestDto,
  ) {
    return this.payoutsService.requestPayoutWithDetails(
      req.user.userId,
      dto.amount,
      dto.currency,
      dto.method,
      dto.destinations,
    );
  }

  @Post('split')
  @ApiOperation({
    summary: 'Request a split payout with fiat and crypto destinations',
    description:
      'Convenience alias for POST /payouts/request with a destinations array. ' +
      'Percentages must sum to 100%. Separate Payout records are created atomically.',
  })
  @ApiBody({
    type: CreatePayoutDto,
    examples: {
      split: {
        summary: '70% fiat / 30% Stellar',
        value: {
          amount: 100,
          currency: 'USD',
          destinations: [
            { method: 'fiat', percentage: 70 },
            { method: 'stellar', percentage: 30 },
          ],
        },
      },
    },
  })
  @ApiResponse({
    status: 201,
    description: 'Split payout requests created successfully',
    type: SplitPayoutRequestResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      'Invalid request, insufficient balance, percentages do not sum to 100, or minimum payout not met',
  })
  async requestSplitPayout(
    @Req() req: RequestWithUser,
    @Body() dto: CreatePayoutDto,
  ) {
    return this.payoutsService.requestPayoutWithDetails(
      req.user.userId,
      dto.amount,
      dto.currency,
      dto.method,
      dto.destinations,
    );
  }

  // `prepare` is the canonical path; `initiate-stellar` is kept for existing clients.
  @Post(['prepare', 'initiate-stellar'])
  @ApiOperation({
    summary: 'Prepare an unsigned Stellar payout transaction',
    description:
      'Builds an unsigned Stellar payment transaction (XDR) from the platform wallet to the payout wallet, ' +
      'persists the XDR and transaction id on the payout record, and leaves the payout in `pending`. ' +
      'The caller signs and submits the XDR; it carries a `payout-<id>` memo and expires at `expiresAt` ' +
      '(STELLAR_PAYOUT_TX_TIMEOUT_SECONDS, default 300). The payout must belong to the caller, be `approved` or ' +
      '`pending` with no prepared transaction, and the amount must match the payout record. ' +
      'Also available as `POST /payouts/initiate-stellar` (legacy alias).',
  })
  @ApiBody({
    type: InitiateStellarPayoutDto,
    examples: {
      approvedPayout: {
        summary: 'Prepare a Stellar payout transaction',
        value: { payoutId: 101, amount: 100 },
      },
    },
  })
  @ApiResponse({
    status: 201,
    description: 'Unsigned Stellar payout transaction prepared successfully',
    type: StellarPayoutInitiationResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      'Validation failed, payout is not ready, minimum payout threshold not met, or the platform balance is insufficient',
    content: {
      'application/json': {
        schema: validationErrorSchema,
        examples: {
          wrongStatus: {
            summary: 'Payout not in an initiable status',
            ...payoutError(400, 'Bad Request', 'Payout must be approved or pending before Stellar initiation (current status: completed)'),
          },
          amountMismatch: {
            summary: 'Amount differs from the payout record',
            ...payoutError(400, 'Bad Request', 'Requested amount does not match payout amount'),
          },
          invalidDestination: {
            summary: 'Invalid destination address',
            ...payoutError(400, 'Bad Request', 'Invalid destination Stellar address'),
          },
          minimumThreshold: {
            summary: 'Below minimum payout threshold',
            ...payoutError(400, 'Bad Request', 'Minimum payout amount is 10 USD'),
          },
          platformBalance: {
            summary: 'Platform wallet underfunded',
            ...payoutError(400, 'Bad Request', 'Insufficient platform balance. Available: 42 XLM'),
          },
        },
      },
    },
  })
  @ApiConflictResponse({
    description: 'An unsigned Stellar transaction has already been prepared for this payout',
    content: {
      'application/json': {
        schema: validationErrorSchema,
        example: {
          statusCode: 409,
          message: 'A Stellar payout transaction is already pending for this payout',
          error: 'Conflict',
        },
      },
    },
  })
  @ApiNotFoundResponse({ description: 'Payout not found' })
  async initiateStellarPayout(
    @Req() req: RequestWithUser,
    @Body() dto: InitiateStellarPayoutDto,
  ) {
    return this.payoutsService.initiateStellarPayout(
      req.user.userId,
      dto.payoutId,
      dto.amount,
    );
  }

  @Get()
  @ApiOperation({
    summary: 'List payouts for the authenticated user',
    description:
      'Returns paginated payout history for the authenticated user only. ' +
      'Supports filtering by status (`pending`, `processing`, `completed`, `failed`, `cancelled`, plus review lifecycle statuses).',
  })
  @ApiQuery({
    name: 'status',
    required: false,
    description: `Filter by payout status.\n\n${PAYOUT_STATUS_SWAGGER_DESCRIPTION}`,
    enum: PAYOUT_STATUS_VALUES,
    example: 'completed',
  })
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    description: 'Page number (1-based, default 1)',
    example: 1,
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description: 'Items per page (default 20, max 100)',
    example: 20,
  })
  @ApiResponse({
    status: 200,
    description:
      'Paginated list of the caller\'s payouts including onChainTxHash and confirmedAt',
    schema: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: { $ref: '#/components/schemas/PayoutResponseDto' },
        },
        total: { type: 'number', example: 1 },
        page: { type: 'number', example: 1 },
        limit: { type: 'number', example: 20 },
        totalPages: { type: 'number', example: 1 },
        hasNextPage: { type: 'boolean', example: false },
        hasPrevPage: { type: 'boolean', example: false },
      },
      example: {
        items: [
          {
            id: 1,
            amount: 120,
            currency: 'USD',
            method: 'stellar',
            status: 'completed',
            onChainTxHash: 'a1b2c3d4e5f6...',
            confirmedAt: '2026-07-26T12:05:00.000Z',
            createdAt: '2026-07-26T12:00:00.000Z',
          },
        ],
        total: 1,
        page: 1,
        limit: 20,
        totalPages: 1,
        hasNextPage: false,
        hasPrevPage: false,
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Invalid status, page, or limit query parameter',
    schema: {
      example: {
        statusCode: 400,
        message: ['page must not be less than 1'],
        error: 'Bad Request',
      },
    },
  })
  @ApiUnauthorizedResponse({ description: 'Unauthorized — JWT required', schema: API_ERROR_SCHEMA })
  @ApiForbiddenResponse({ description: 'Forbidden', schema: API_ERROR_SCHEMA })
  async listPayouts(
    @Req() req: RequestWithUser,
    @Query() query: ListPayoutsQueryDto,
  ): Promise<PaginatedResponseDto<PayoutResponseDto>> {
    return this.payoutsService.getPayouts(
      req.user.userId,
      query.status,
      query.page ?? 1,
      query.limit ?? 20,
    );
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Get a specific payout by ID',
    description:
      'Returns payout details for the authenticated owner only. Includes status, onChainTxHash, and confirmedAt.',
  })
  @ApiParam({ name: 'id', description: 'Payout ID', example: 1 })
  @ApiResponse({
    status: 200,
    description:
      'Payout details including current status, on-chain transaction hash, and confirmation timestamp',
    type: PayoutResponseDto,
    content: {
      'application/json': {
        examples: {
          completed: {
            summary: 'Completed Stellar payout',
            value: {
              id: 1,
              amount: 120,
              currency: 'USD',
              method: 'stellar',
              status: 'completed',
              onChainTxHash: 'a1b2c3d4e5f6...',
              confirmedAt: '2026-07-26T12:05:00.000Z',
              createdAt: '2026-07-26T12:00:00.000Z',
            },
          },
        },
      },
    },
  })
  @ApiUnauthorizedResponse({ description: 'Unauthorized — JWT required', schema: API_ERROR_SCHEMA })
  @ApiForbiddenResponse({ description: 'Forbidden', schema: API_ERROR_SCHEMA })
  @ApiBadRequestResponse({
    description: 'Payout ID must be a positive integer',
    schema: {
      example: {
        statusCode: 400,
        message: 'Validation failed (numeric string is expected)',
        error: 'Bad Request',
      },
    },
  })
  @ApiNotFoundResponse({
    description: 'Payout not found (missing or not owned by caller)',
    schema: API_ERROR_SCHEMA,
  })
  @ApiBadRequestResponse({
    description: 'Payout ID must be an integer',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'number', example: 400 },
        message: {
          type: 'string',
          example: 'Validation failed (numeric string is expected)',
        },
        error: { type: 'string', example: 'Bad Request' },
      },
    },
  })
  @ApiNotFoundResponse({ description: 'Payout not found' })
  async getPayout(
    @Req() req: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.payoutsService.getPayoutById(req.user.userId, id);
  }

  @Get(':id/on-chain-status')
  @ApiOperation({
    summary: 'Verify and return on-chain transaction details for a Stellar payout',
    description:
      'Queries Horizon for the stored onChainTxHash, verifies transaction success, destination, and amount, ' +
      'updates payout status (completed/failed), and returns confirmation details including confirmedAt.',
  })
  @ApiParam({ name: 'id', description: 'Payout ID', example: 1 })
  @ApiResponse({
    status: 200,
    description:
      'Real-time on-chain status including found/successful/confirmedAt from Horizon',
    type: PayoutOnChainStatusResponseDto,
    schema: {
      type: 'object',
      required: ['id', 'status', 'onChainTxHash', 'confirmedAt', 'onChain'],
      properties: {
        id: { type: 'number', example: 1 },
        status: { type: 'string', example: 'completed' },
        onChainTxHash: { type: 'string', nullable: true, example: 'a1b2c3d4e5f6...' },
        confirmedAt: { type: 'string', format: 'date-time', nullable: true, example: '2026-07-26T12:05:00.000Z' },
        onChain: {
          type: 'object',
          properties: {
            found: { type: 'boolean', example: true },
            successful: { type: 'boolean', example: true },
            confirmedAt: { type: 'string', format: 'date-time', example: '2026-07-26T12:05:00.000Z' },
            destination: { type: 'string', example: 'GABCDEF...' },
            transferredAmount: { type: 'number', example: 120 },
          },
        },
      },
    },
    content: {
      'application/json': {
        examples: {
          confirmed: {
            summary: 'Confirmed on-chain',
            value: {
              id: 1,
              status: 'completed',
              onChainTxHash: 'a1b2c3d4e5f6...',
              confirmedAt: '2026-07-26T12:05:00.000Z',
              onChain: {
                found: true,
                successful: true,
                confirmedAt: '2026-07-26T12:05:00.000Z',
                destination: 'GABCDEF...',
                transferredAmount: 120,
              },
            },
          },
        },
      },
    },
  })
  @ApiNotFoundResponse({
    description:
      'Payout not found, or transaction-not-found when the hash is missing from Horizon / not stored',
    schema: {
      example: {
        statusCode: 404,
        error: 'Not Found',
        message: 'transaction-not-found',
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Payout ID must be a positive integer',
    schema: {
      example: {
        statusCode: 400,
        message: 'Validation failed (numeric string is expected)',
        error: 'Bad Request',
      },
    },
  })
  @ApiConflictResponse({
    description:
      'verification-conflict — on-chain destination or amount does not match the payout',
    schema: {
      example: {
        statusCode: 409,
        error: 'Conflict',
        message: 'verification-conflict',
        details: 'Amount mismatch: expected 120, got 100',
      },
    },
  })
  async getOnChainStatus(
    @Req() req: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.payoutsService.getOnChainStatus(req.user.userId, id);
  }

  @Post(':id/process')
  @ApiOperation({
    summary: 'Process a payout',
    description:
      'Submits the payout and verifies the resulting Stellar transaction.',
  })
  @ApiParam({ name: 'id', description: 'Payout ID', example: 1 })
  @ApiResponse({
    status: 200,
    description: 'Payout processed and verified',
    type: PayoutProcessResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Payout is not approved, is already completed, has no wallet, or is below the minimum',
    content: {
      'application/json': {
        schema: validationErrorSchema,
        examples: {
          notApproved: {
            summary: 'Payout not approved',
            ...payoutError(400, 'Bad Request', 'Payout must be approved before processing (current status: pending_review)'),
          },
          alreadyCompleted: {
            summary: 'Payout already completed',
            ...payoutError(400, 'Bad Request', 'Payout is already in completed status'),
          },
        },
      },
    },
  })
  @ApiInternalServerErrorResponse({
    description:
      'Stellar submission or on-chain verification failed. The payout is marked `failed` and a retry is scheduled with exponential backoff until MAX_PAYOUT_RETRIES is reached.',
    schema: validationErrorSchema,
  })
  @ApiNotFoundResponse({ description: 'Payout not found' })
  async processPayout(@Param('id', ParseIntPipe) id: number) {
    return this.payoutsService.processPayout(id);
  }

  @Post(':id/retry')
  @ApiOperation({
    summary: 'Retry a failed crypto payout',
    description:
      'Manually re-queue a failed or pending_retry payout with exponential backoff. Sets nextRetryAt/failureReason.',
  })
  @ApiParam({ name: 'id', description: 'Payout ID', example: 1 })
  @ApiResponse({ status: 200, description: 'Payout re-queued for retry' })
  @ApiBadRequestResponse({ description: 'Payout is not retryable or max retries exceeded' })
  @ApiNotFoundResponse({ description: 'Payout not found' })
  async retryPayout(
    @Req() req: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.payoutsService.retryPayout(id, req.user.userId);
  }

  @Post(':id/cancel')
  @ApiOperation({ summary: 'Cancel a pending payout request' })
  @ApiParam({ name: 'id', description: 'Payout ID', example: 1 })
  @ApiResponse({
    status: 200,
    description: 'Payout canceled successfully',
    type: PayoutResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Payout cannot be canceled' })
  @ApiNotFoundResponse({ description: 'Payout not found' })
  async cancelPayout(
    @Req() req: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.payoutsService.cancelPayout(req.user.userId, id);
  }

  @Get(':id/receipt')
  @ApiOperation({
    summary: 'Download payout receipt as PDF',
    description:
      'Downloads the payout receipt as a PDF file for a completed payout owned by the authenticated user. ' +
      'Requires authentication. Only the payout owner can access the receipt.',
  })
  @ApiParam({ name: 'id', description: 'Payout ID', example: 1 })
  @ApiResponse({
    status: 200,
    description: 'PDF receipt file (application/pdf)',
    content: {
      'application/pdf': {
        schema: {
          type: 'string',
          format: 'binary',
        },
      },
    },
  })
  @ApiUnauthorizedResponse({ description: 'Unauthorized — missing or invalid access token' })
  @ApiNotFoundResponse({ description: 'Payout not found or not owned by the authenticated user' })
  @ApiConflictResponse({
    description:
      'Receipt is not yet available — payout is not completed, or receipt metadata has not been generated yet',
  })
  async getPayoutReceipt(
    @Req() req: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
    @Res() res: Response,
  ): Promise<void> {
    const file = await this.payoutsService.getPayoutReceiptPdf(
      req.user.userId,
      id,
    );

    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="payout-receipt-${id}.pdf"`,
    });

    res.send(file);
  }

  @Get(':id/receipt/metadata')
  @ApiOperation({
    summary: 'Get payout receipt metadata',
    description:
      'Retrieves receipt metadata including receipt ID, email status, and timestamps.',
  })
  @ApiParam({ name: 'id', description: 'Payout ID', example: 1 })
  @ApiResponse({
    status: 200,
    description: 'Receipt metadata',
    type: PayoutReceiptDto,
  })
  @ApiNotFoundResponse({ description: 'Receipt not found' })
  async getReceiptMetadata(
    @Req() req: RequestWithUser,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<PayoutReceiptDto> {
    return this.payoutsService.getReceiptMetadata(req.user.userId, id);
  }
}
