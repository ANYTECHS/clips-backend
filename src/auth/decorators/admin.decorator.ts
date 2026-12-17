import { SetMetadata, UseGuards, applyDecorators } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse } from '@nestjs/swagger';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';
import { AdminGuard } from '../../common/guards/admin.guard';

/**
 * Metadata key used to flag a route (or controller) as admin-only.
 *
 * Set by `@Admin()` and read by role-aware admin guards to detect admin-only
 * handlers.
 */
export const ADMIN_KEY = 'isAdmin';

/**
 * @Admin() composite decorator.
 *
 * Applies admin-only access control and Swagger documentation. Automatically
 * applies:
 * - `ADMIN_KEY` metadata so role-aware admin guards can detect the route
 * - `JwtAuthGuard` for authentication
 * - `AdminGuard`, which requires an `x-admin-secret` header matching the
 *   `ADMIN_SECRET` environment variable
 * - `@ApiBearerAuth()` and a `403` response for Swagger documentation
 *
 * Usage on controller classes or individual methods (typically alongside
 * `@Auth()`):
 * ```typescript
 * @Controller('admin')
 * @Auth()
 * @Admin()
 * export class AdminController { ... }
 * ```
 */
export const Admin = () =>
  applyDecorators(
    SetMetadata(ADMIN_KEY, true),
    UseGuards(JwtAuthGuard, AdminGuard),
    ApiBearerAuth('access-token'),
    ApiForbiddenResponse({
      description:
        'Forbidden — admin access required. Verify x-admin-secret header matches ADMIN_SECRET.',
    }),
  );
