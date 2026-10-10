import { describe, expect, it } from 'vitest';
import { resolveAccessRefreshOutcome } from '../access-refresh-outcome';

const FUTURE_EXP_SECONDS = Math.floor(Date.now() / 1000) + 60 * 60;
const PAST_EXP_SECONDS = Math.floor(Date.now() / 1000) - 60;

function jwtWithExp(expSeconds: number): string {
  const payload = Buffer.from(JSON.stringify({ exp: expSeconds })).toString('base64url');
  return `header.${payload}.signature`;
}

describe('resolveAccessRefreshOutcome', () => {
  it('keeps a still-valid access token when rotation fails', () => {
    const access = jwtWithExp(FUTURE_EXP_SECONDS);
    expect(resolveAccessRefreshOutcome(access, null)).toEqual({ kind: 'keep', access });
  });

  it('uses the rotated access token when refresh succeeds', () => {
    const access = jwtWithExp(FUTURE_EXP_SECONDS);
    const rotated = jwtWithExp(FUTURE_EXP_SECONDS + 60);
    expect(resolveAccessRefreshOutcome(access, rotated)).toEqual({
      kind: 'rotated',
      access: rotated,
    });
  });

  it('expires the session only when the access token is already expired', () => {
    expect(resolveAccessRefreshOutcome(jwtWithExp(PAST_EXP_SECONDS), null)).toEqual({
      kind: 'expired',
    });
  });

  it('reports a missing access token', () => {
    expect(resolveAccessRefreshOutcome(null, null)).toEqual({ kind: 'missing' });
  });
});
