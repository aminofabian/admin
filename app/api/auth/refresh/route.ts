import { NextRequest, NextResponse } from 'next/server';
import { resolveAccessRefreshOutcome } from '@/lib/auth/access-refresh-outcome';
import { isJwtExpired } from '@/lib/auth/jwt-exp';

const BACKEND_URL = (process.env.NEXT_PUBLIC_API_URL || 'https://api.serverhub.biz').replace(
  /\/$/,
  '',
);
const ADMIN_REFRESH_PATH = '/auth/refresh-token/';
const REFRESH_ATTEMPTS = 2;
const REFRESH_RETRY_DELAY_MS = 400;
const REFRESH_TIMEOUT_MS = 10_000;
const BEARER_PREFIX = 'Bearer ';

function readAccessToken(request: NextRequest): string | null {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith(BEARER_PREFIX)) return null;
  const token = authHeader.slice(BEARER_PREFIX.length).trim();
  return token || null;
}

function pickAccess(data: Record<string, unknown> | null): string | null {
  if (!data) return null;
  if (typeof data.token === 'string' && data.token) return data.token;
  if (typeof data.access === 'string' && data.access) return data.access;
  const auth = data.auth_token;
  if (auth && typeof auth === 'object' && typeof (auth as { access?: string }).access === 'string') {
    return (auth as { access: string }).access;
  }
  return null;
}

function pickRefresh(data: Record<string, unknown> | null): string | undefined {
  if (!data) return undefined;
  if (typeof data.refresh === 'string' && data.refresh) return data.refresh;
  const auth = data.auth_token;
  if (
    auth &&
    typeof auth === 'object' &&
    typeof (auth as { refresh?: string }).refresh === 'string'
  ) {
    return (auth as { refresh: string }).refresh;
  }
  return undefined;
}

function successResponse(access: string, refresh?: string, message = 'Token refreshed') {
  return NextResponse.json({
    status: 'success',
    message,
    token: access,
    access,
    ...(refresh ? { refresh } : {}),
  });
}

function isTransientRefreshError(error: unknown): boolean {
  return (
    error instanceof TypeError ||
    (error instanceof Error &&
      (error.name === 'TimeoutError' ||
        error.name === 'AbortError' ||
        /network|fetch|timeout|abort/i.test(error.message)))
  );
}

async function postAdminRefresh(access: string): Promise<Response> {
  return fetch(`${BACKEND_URL}${ADMIN_REFRESH_PATH}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `${BEARER_PREFIX}${access}`,
    },
    body: JSON.stringify({ token: access, timestamp: Date.now() }),
    signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
  });
}

async function requestRefreshedAccess(
  access: string,
): Promise<{ access: string; refresh?: string } | null> {
  let lastError: unknown;

  for (let attempt = 0; attempt < REFRESH_ATTEMPTS; attempt += 1) {
    try {
      const response = await postAdminRefresh(access);
      if (!response.ok) return null;
      const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      const nextAccess = pickAccess(data);
      if (!nextAccess) return null;
      return { access: nextAccess, refresh: pickRefresh(data) };
    } catch (error) {
      lastError = error;
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, REFRESH_RETRY_DELAY_MS));
      }
    }
  }

  throw lastError;
}

function respondToRefresh(
  access: string | null,
  rotated: { access: string; refresh?: string } | null,
) {
  const outcome = resolveAccessRefreshOutcome(access, rotated?.access);
  if (outcome.kind === 'rotated') return successResponse(outcome.access, rotated?.refresh);
  if (outcome.kind === 'keep') return successResponse(outcome.access, undefined, 'Token is valid');
  if (outcome.kind === 'expired') {
    return NextResponse.json({ status: 'error', message: 'Token refresh failed' }, { status: 401 });
  }
  return NextResponse.json({ status: 'error', message: 'No token found' }, { status: 401 });
}

/**
 * Rotate the admin access JWT at `POST /auth/refresh-token/`.
 * Body is `{ token, timestamp }` with `Authorization: Bearer <access>`.
 * A failed call keeps the current access token when it has not expired.
 */
export async function POST(request: NextRequest) {
  const access = readAccessToken(request);

  try {
    const rotated = access ? await requestRefreshedAccess(access) : null;
    return respondToRefresh(access, rotated);
  } catch (error) {
    console.error('Token refresh error:', error);
    if (isTransientRefreshError(error) && access && !isJwtExpired(access)) {
      return successResponse(access, undefined, 'Token is valid');
    }
    if (isTransientRefreshError(error)) {
      return NextResponse.json(
        { status: 'error', message: 'Network error, unable to refresh token', temporary: true },
        { status: 503 },
      );
    }
    return respondToRefresh(access, null);
  }
}
