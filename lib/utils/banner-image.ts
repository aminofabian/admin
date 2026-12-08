import { API_BASE_URL } from '@/lib/constants/api';

/**
 * Banner uploads are Django media files (`/media/banners/...`).
 * ServerHub serves those files from the site host, not the API host:
 * `https://api.serverhub.biz/media/...` 404s, while the same path on
 * `https://serverhub.biz` returns the image. Bruii serves `/media` on the
 * API host, so that host is left as-is.
 */
const MEDIA_HOST_ALIASES: Record<string, string> = {
  'api.serverhub.biz': 'serverhub.biz',
};

export function resolveBannerImageUrl(
  url: string | null | undefined,
  apiBase: string = API_BASE_URL,
): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return trimmed;

  let absolute = trimmed;
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    const base = apiBase.replace(/\/$/, '');
    if (!base) return trimmed;
    absolute = trimmed.startsWith('/') ? `${base}${trimmed}` : `${base}/${trimmed}`;
  }

  try {
    const parsed = new URL(absolute);
    if (parsed.pathname.startsWith('/media/')) {
      const alias = MEDIA_HOST_ALIASES[parsed.hostname];
      if (alias) parsed.hostname = alias;
    }
    return parsed.toString();
  } catch {
    return absolute;
  }
}
