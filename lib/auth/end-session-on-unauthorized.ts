import { TOKEN_KEY } from '@/lib/constants/api';
import { storage } from '@/lib/utils/storage';
import { redirectToLoginAfterAuthFailure } from '@/lib/auth/ensure-fresh-access-token';
import { shouldEndSessionAfterStatus } from '@/lib/auth/should-end-session';

/** Clear storage and open login only when the access JWT is missing or expired. */
export function endSessionOnUnauthorized(status: number): boolean {
  const token = storage.get(TOKEN_KEY);
  if (!shouldEndSessionAfterStatus(status, token)) return false;
  redirectToLoginAfterAuthFailure();
  return true;
}
