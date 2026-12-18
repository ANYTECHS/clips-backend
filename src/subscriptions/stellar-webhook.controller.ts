import {
  Controller,
  Post,
  Headers,
  UnauthorizedException,
  BadRequestException,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiOperation,
  ApiTags,
  ApiHeader,
  ApiBody,
  ApiOkResponse,
  ApiExtraModels,
  getSchemaPath,
} from '@nestjs/swagger';
import { StellarWebhookService } from './stellar-webhook.service';
import {
  StellarWebhookPayloadDto,
  StellarWebhookResponseDto,
} from './dto/stellar-webhook-payload.dto';
import { RawBody } from './decorators/raw-body.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { ApiStandardErrors } from '../common/decorators/api-standard-errors.decorator';

@ApiTags('Webhooks')
@ApiExtraModels(StellarWebhookResponseDto)
@Controller('webhooks/stellar')
export class StellarWebhookController {
  constructor(private readonly stellarWebhookService: StellarWebhookService) {}

  @Public()
  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Receive Stellar payment webhook',
    description:
      'Public callback endpoint for receiving Stellar payment webhooks with HMAC-SHA256 signature verification. ' +
      'Verifies the transaction and paid asset on Horizon before activating the matching subscription. ' +
      'Duplicate webhooks (same transaction hash) are accepted idempotently and return 200.',
  })
  @ApiBody({
    type: StellarWebhookPayloadDto,
    description:
      'Stellar payment event payload. Must include transaction_hash or hash.',
  })
  @ApiHeader({
    name: 'X-Webhook-Signature',
    description: 'HMAC-SHA256 signature of the raw body (hex encoded)',
    required: true,
  })
  @ApiOkResponse({
    description: 'Webhook processed successfully or duplicate detected',
    type: StellarWebhookResponseDto,
    content: {
      'application/json': {
        schema: { $ref: getSchemaPath(StellarWebhookResponseDto) },
        examples: {
          processed: {
            summary: 'Payment verified and subscription activated',
            value: {
              success: true,
              message: 'Webhook processed successfully',
            },
          },
          duplicate: {
            summary: 'Duplicate webhook acknowledged idempotently',
            value: {
              success: true,
              message: 'Duplicate webhook - already processed',
            },
          },
        },
      },
    },
  })
  @ApiStandardErrors(400, 401, 429, 500)
  async receiveWebhook(
    @RawBody() rawBody: Buffer,
    @Headers('x-webhook-signature') signature: string,
  ): Promise<StellarWebhookResponseDto> {
    // Validate signature header presence
    if (!signature) {
      throw new UnauthorizedException('Missing X-Webhook-Signature header');
    }

    // Validate body presence
    if (!rawBody || rawBody.length === 0) {
      throw new BadRequestException('Missing request body');
    }

    // Process webhook with verification and idempotency
    return this.stellarWebhookService.processWebhook(rawBody, signature);
  }
}
