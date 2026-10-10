import { isJwtExpired } from './jwt-exp';

const MIN_TOKEN_LENGTH = 11;
const MAX_TOKEN_LENGTH = 3999;

export type AccessRefreshOutcome =
  | { kind: 'missing' }
  | { kind: 'rotated'; access: string }
  | { kind: 'keep'; access: string }
  | { kind: 'expired' };

function isUsableToken(token: string | null | undefined): token is string {
  return typeof token === 'string' && token.length >= MIN_TOKEN_LENGTH && token.length <= MAX_TOKEN_LENGTH;
}

/**
 * Admin refresh uses only `POST /auth/refresh-token/`.
 * A failed rotation keeps a still-valid access token.
 */
export function resolveAccessRefreshOutcome(
  access: string | null | undefined,
  rotatedAccess: string | null | undefined,
): AccessRefreshOutcome {
  if (!isUsableToken(access)) return { kind: 'missing' };
  if (isUsableToken(rotatedAccess)) return { kind: 'rotated', access: rotatedAccess };
  if (!isJwtExpired(access)) return { kind: 'keep', access };
  return { kind: 'expired' };
}
