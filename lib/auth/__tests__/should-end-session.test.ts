import { describe, expect, it } from 'vitest';
import { shouldEndSessionAfterStatus } from '../should-end-session';

const FUTURE_EXP_SECONDS = Math.floor(Date.now() / 1000) + 60 * 60;
const PAST_EXP_SECONDS = Math.floor(Date.now() / 1000) - 60;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;

function jwtWithExp(expSeconds: number): string {
  const payload = Buffer.from(JSON.stringify({ exp: expSeconds })).toString('base64url');
  return `header.${payload}.signature`;
}

describe('shouldEndSessionAfterStatus', () => {
  it('keeps the session on 401 while the access token is still valid', () => {
    expect(shouldEndSessionAfterStatus(UNAUTHORIZED, jwtWithExp(FUTURE_EXP_SECONDS))).toBe(false);
  });

  it('ends the session on 401 when the access token is missing or expired', () => {
    expect(shouldEndSessionAfterStatus(UNAUTHORIZED, null)).toBe(true);
    expect(shouldEndSessionAfterStatus(UNAUTHORIZED, jwtWithExp(PAST_EXP_SECONDS))).toBe(true);
  });

  it('does not end the session on 403', () => {
    expect(shouldEndSessionAfterStatus(FORBIDDEN, null)).toBe(false);
    expect(shouldEndSessionAfterStatus(FORBIDDEN, jwtWithExp(PAST_EXP_SECONDS))).toBe(false);
  });
});
