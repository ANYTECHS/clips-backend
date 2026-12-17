import { Injectable, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { throwUnauthorized } from '../../common/helpers/auth-error.helper';

/**
 * Passport-backed JWT guard. Routes marked with @Public() bypass
 * authentication; failures are normalized through the shared
 * auth-error helper so error payloads stay consistent.
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    return super.canActivate(context);
  }

  handleRequest<TUser>(err: unknown, user: TUser): TUser {
    if (err || !user) {
      throwUnauthorized({
        message: 'Authentication required',
        errorCode: 'UNAUTHORIZED',
        reason: err instanceof Error ? err.message : undefined,
      });
    }
    return user;
  }
}
