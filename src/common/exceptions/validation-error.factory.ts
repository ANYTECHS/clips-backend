import { BadRequestException, HttpStatus } from '@nestjs/common';
import {
  ValidationErrorResponseDto,
  ValidationFieldError,
} from '../dtos/validation-error-response.dto';

export const VALIDATION_FAILED_MESSAGE = 'Validation failed';
export const VALIDATION_FAILED_ERROR = 'Bad Request';

/**
 * Builds the standardized validation error body shared by every validation
 * failure. Never includes stack traces, constraint internals, or submitted
 * values — only the offending field names and human-readable messages.
 */
export function createValidationErrorResponse(
  details: ValidationFieldError[],
  message: string = VALIDATION_FAILED_MESSAGE,
): ValidationErrorResponseDto {
  return {
    statusCode: HttpStatus.BAD_REQUEST,
    message,
    error: VALIDATION_FAILED_ERROR,
    details,
  };
}

/**
 * Reusable exception factory: converts one or more field-level validation
 * failures into a single `BadRequestException` carrying the standard body.
 *
 * Supports multiple errors per field and across fields in one response.
 */
export function validationExceptionFactory(
  details: ValidationFieldError[],
  message: string = VALIDATION_FAILED_MESSAGE,
): BadRequestException {
  return new BadRequestException(createValidationErrorResponse(details, message));
}
