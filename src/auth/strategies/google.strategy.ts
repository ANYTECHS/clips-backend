import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy, Profile } from 'passport-google-oauth20';
import { AuthService } from '../auth.service';

@Injectable()
export class GoogleStrategy extends PassportStrategy(Strategy, 'google') {
  constructor(private readonly authService: AuthService) {
    super({
      clientID: process.env.GOOGLE_CLIENT_ID || '',
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
      callbackURL:
        process.env.GOOGLE_CALLBACK_URL ||
        'http://localhost:3000/auth/google/callback',
      scope: ['profile', 'email'],
      passReqToCallback: false,
    });

    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
      // Avoid leaking placeholder credentials into misconfigured environments.
      // The OAuth routes will fail fast when invoked without proper config.
      // eslint-disable-next-line no-console
      console.warn('[auth] Google OAuth is not fully configured: set GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET/GOOGLE_CALLBACK_URL.');
    }
  }

  async validate(accessToken: string, refreshToken: string, profile: Profile) {
    const emails = profile.emails || [];
    const email = emails.length ? emails[0].value : null;
    const name = profile.displayName ?? null;
    const picture =
      (profile.photos && profile.photos.length && profile.photos[0].value) ||
      null;
    const user = await this.authService.findOrCreateGoogleUser({
      provider: 'google',
      providerId: profile.id,
      email,
      name,
      picture,
    });
    return user;
  }
}
