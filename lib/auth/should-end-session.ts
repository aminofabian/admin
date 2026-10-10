import { isJwtExpired } from './jwt-exp';

const UNAUTHORIZED = 401;

/** A 401 ends the session only when the stored access JWT is missing or already expired. */
export function shouldEndSessionAfterStatus(
  status: number,
  token: string | null | undefined,
): boolean {
  if (status !== UNAUTHORIZED) return false;
  if (!token) return true;
  return isJwtExpired(token);
}
