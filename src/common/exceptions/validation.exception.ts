import { HttpException, HttpStatus } from '@nestjs/common';
import {
  ValidationErrorResponseDto,
  ValidationFieldError,
} from '../dtos/validation-error-response.dto';
import { createValidationErrorResponse } from './validation-error.factory';

/**
 * Standardized validation exception. Accepts either per-field error lists or
 * a simple `Record<field, messages>` map and always produces the shared
 * `ValidationErrorResponseDto` body.
 */
export class ValidationException extends HttpException {
  public readonly details: ValidationFieldError[];

  constructor(
    message: string = 'Validation failed',
    errors?: Record<string, string[]> | ValidationFieldError[],
  ) {
    const details = Array.isArray(errors)
      ? errors
      : Object.entries(errors ?? {}).map(([field, messages]) => ({
          field,
          errors: messages,
        }));
    const body: ValidationErrorResponseDto = createValidationErrorResponse(
      details,
      message,
    );
    super(body, HttpStatus.BAD_REQUEST);
    this.details = details;
  }
}
