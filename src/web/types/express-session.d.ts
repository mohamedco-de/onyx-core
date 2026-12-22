import type { SessionUser } from '../../types';

declare module 'express-session' {
  interface SessionData {
    user?: SessionUser;
    oauthState?: string;
    oauthVerifier?: string;
    firstLogin?: boolean;
    lang?: 'en' | 'ar';
  }
}
