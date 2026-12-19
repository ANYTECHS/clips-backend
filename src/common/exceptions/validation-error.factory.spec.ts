import { HttpStatus } from '@nestjs/common';
import {
  createValidationErrorResponse,
  validationExceptionFactory,
} from './validation-error.factory';
import { ValidationException } from './validation.exception';

describe('validation-error.factory', () => {
  it('builds a standardized response with multiple field errors', () => {
    const details = [
      { field: 'email', errors: ['Please provide a valid email address'] },
      { field: 'password', errors: ['Password is required', 'Password must be at least 10 characters'] },
    ];
    const body = createValidationErrorResponse(details);

    expect(body.statusCode).toBe(HttpStatus.BAD_REQUEST);
    expect(body.message).toBe('Validation failed');
    expect(body.error).toBe('Bad Request');
    expect(body.details).toHaveLength(2);
    expect(body.details[0].field).toBe('email');
    expect(body.details[1].errors).toHaveLength(2);
  });

  it('does not expose internal information in the response body', () => {
    const body = createValidationErrorResponse([
      { field: 'email', errors: ['Please provide a valid email address'] },
    ]);
    const serialized = JSON.stringify(body);
    expect(serialized).not.toMatch(/stack|constraint|target|value/i);
  });

  it('returns a BadRequestException carrying the standard body', () => {
    const exception = validationExceptionFactory([
      { field: 'name', errors: ['Name must be at least 2 characters long'] },
    ]);
    const response = exception.getResponse() as Record<string, unknown>;

    expect(exception.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(response.statusCode).toBe(HttpStatus.BAD_REQUEST);
    expect(response.message).toBe('Validation failed');
    expect(Array.isArray(response.details)).toBe(true);
  });
});

describe('ValidationException', () => {
  it('accepts a field-error list and produces the standard body', () => {
    const exception = new ValidationException('Validation failed', [
      { field: 'email', errors: ['Invalid email format'] },
    ]);
    const response = exception.getResponse() as Record<string, unknown>;

    expect(response.statusCode).toBe(HttpStatus.BAD_REQUEST);
    expect(response.error).toBe('Bad Request');
    expect(exception.details).toEqual([
      { field: 'email', errors: ['Invalid email format'] },
    ]);
  });

  it('accepts a Record map and normalizes it to field errors', () => {
    const exception = new ValidationException('Validation failed', {
      email: ['Please provide a valid email address'],
      password: ['Password is required'],
    });
    const response = exception.getResponse() as {
      details: Array<{ field: string; errors: string[] }>;
    };

    expect(response.details).toHaveLength(2);
    expect(response.details[0].field).toBe('email');
    expect(response.details[1].field).toBe('password');
  });

  it('supports multiple errors for a single field', () => {
    const exception = new ValidationException(undefined, {
      password: [
        'Password must be at least 10 characters',
        'Password must contain uppercase, lowercase, a number and a special character',
      ],
    });
    const response = exception.getResponse() as {
      details: Array<{ field: string; errors: string[] }>;
    };

    expect(response.details[0].errors).toHaveLength(2);
  });
});
