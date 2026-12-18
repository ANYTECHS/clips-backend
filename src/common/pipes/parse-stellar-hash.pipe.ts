import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { STELLAR_TX_HASH_REGEX } from '@clipcash/shared';

/**
 * Route-parameter pipe for Stellar / Soroban transaction hashes.
 *
 * Rejects the request with HTTP 400 before any database or Horizon lookup is
 * made when the raw parameter is not a 64-character lowercase hex string.
 * The accepted format (`STELLAR_TX_HASH_REGEX`) is sourced from
 * `@clipcash/shared` so the canonical definition stays in one place.
 *
 * Usage:
 *   @Param('hash', ParseStellarHashPipe) hash: string
 */
@Injectable()
export class ParseStellarHashPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    const trimmed = (typeof value === 'string' ? value : String(value)).trim().toLowerCase();

    if (!STELLAR_TX_HASH_REGEX.test(trimmed)) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'Validation failed (64-character hex transaction hash expected)',
        error: 'Bad Request',
      });
    }

    return trimmed;
  }
}
