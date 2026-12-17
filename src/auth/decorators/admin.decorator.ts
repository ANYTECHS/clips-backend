import { UseGuards, applyDecorators } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse } from '@nestjs/swagger';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';
import { AdminGuard } from '../../common/guards/admin.guard';

/**
 * Metadata key consumed by auth/guards/admin.guard.ts.
 */
export const ADMIN_KEY = 'isAdmin';

/**
 * @Admin() composite decorator.
 *
 * Applies admin-only access control and Swagger documentation:
 * - JwtAuthGuard for authentication
 * - AdminGuard for the admin authorization check
 * - @ApiBearerAuth() / @ApiForbiddenResponse() for Swagger docs
 *
 * Requires the `x-admin-secret` header to match the ADMIN_SECRET env var.
 */
export const Admin = () =>
  applyDecorators(
    UseGuards(JwtAuthGuard, AdminGuard),
    ApiBearerAuth('access-token'),
    ApiForbiddenResponse({
      description:
        'Forbidden — admin access required. Verify x-admin-secret header matches ADMIN_SECRET.',
    }),
  );
