import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { STELLAR_PUBLIC_KEY_REGEX } from '@clipcash/shared';

/**
 * Route-parameter pipe for Stellar public key addresses.
 *
 * Stellar public keys (G... addresses) are 56-character base32 strings that
 * always begin with 'G'. The accepted format is sourced from
 * `@clipcash/shared` (`STELLAR_PUBLIC_KEY_REGEX`) so the canonical definition
 * stays in one place. Full checksum verification would require the Stellar SDK
 * and is out of scope for a route-parameter pipe.
 *
 * Rejects the request with HTTP 400 before any database or on-chain query when
 * the raw parameter does not look like a valid Stellar G... address.
 *
 * Usage:
 *   @Param('address', ParseStellarAddressPipe) address: string
 */
@Injectable()
export class ParseStellarAddressPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    const trimmed = (typeof value === 'string' ? value : String(value)).trim();

    if (!STELLAR_PUBLIC_KEY_REGEX.test(trimmed)) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'Validation failed (56-character Stellar address starting with G expected)',
        error: 'Bad Request',
      });
    }

    return trimmed;
  }
}
