import { applyDecorators, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';
import { RolesGuard } from '../guards/roles.guard';
import { Roles } from './roles.decorator';

/**
 * Composite decorator that applies JWT authentication, role authorization,
 * and Swagger authentication documentation.
 *
 * Usage:
 *   @Auth()                   — any authenticated user
 *   @Auth() + @Roles('admin') — authenticated admin
 *   @Auth('admin', 'editor')  — authenticated admin OR editor
 */
export const Auth = (...roles: string[]) =>
  roles.length
    ? applyDecorators(
        UseGuards(JwtAuthGuard, RolesGuard),
        Roles(...roles),
        ApiBearerAuth('access-token'),
        ApiUnauthorizedResponse({
          description: 'Unauthorized — JWT token required',
          schema: {
            type: 'object',
            required: ['statusCode', 'errorCode', 'message'],
            properties: {
              statusCode: { type: 'number', example: 401 },
              errorCode: { type: 'string', example: 'UNAUTHORIZED' },
              message: { type: 'string', example: 'Authentication required' },
              reason: { type: 'string' },
            },
          },
        }),
      )
    : applyDecorators(
        UseGuards(JwtAuthGuard, RolesGuard),
        ApiBearerAuth('access-token'),
        ApiUnauthorizedResponse({
          description: 'Unauthorized — JWT token required',
          schema: {
            type: 'object',
            required: ['statusCode', 'errorCode', 'message'],
            properties: {
              statusCode: { type: 'number', example: 401 },
              errorCode: { type: 'string', example: 'UNAUTHORIZED' },
              message: { type: 'string', example: 'Authentication required' },
              reason: { type: 'string' },
            },
          },
        }),
      );
