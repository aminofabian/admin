import { describe, expect, it } from 'vitest';
import { resolveBannerImageUrl } from '../banner-image';

const FILE = '/media/banners/admin/web/1000001601_HMWgikK.jpg';

describe('resolveBannerImageUrl', () => {
  it('returns an empty string for missing values', () => {
    expect(resolveBannerImageUrl(null)).toBe('');
    expect(resolveBannerImageUrl(undefined)).toBe('');
    expect(resolveBannerImageUrl('  ')).toBe('');
  });

  it('leaves data and blob previews unchanged', () => {
    expect(resolveBannerImageUrl('data:image/jpeg;base64,abc')).toBe('data:image/jpeg;base64,abc');
    expect(resolveBannerImageUrl('blob:http://localhost/id')).toBe('blob:http://localhost/id');
  });

  it('leaves unrelated absolute URLs unchanged', () => {
    const cloudinary = 'https://res.cloudinary.com/demo/image/upload/v1/banners/hero.jpg';
    expect(resolveBannerImageUrl(cloudinary)).toBe(cloudinary);
  });

  it('points ServerHub API media URLs at the site host that actually serves them', () => {
    expect(
      resolveBannerImageUrl(`https://api.serverhub.biz${FILE}`),
    ).toBe(`https://serverhub.biz${FILE}`);
  });

  it('resolves relative media paths against the API, then the site host', () => {
    expect(resolveBannerImageUrl(FILE, 'https://api.serverhub.biz')).toBe(
      `https://serverhub.biz${FILE}`,
    );
    expect(resolveBannerImageUrl(FILE.slice(1), 'https://api.serverhub.biz/')).toBe(
      `https://serverhub.biz${FILE}`,
    );
  });

  it('keeps Bruii media on the API host', () => {
    expect(resolveBannerImageUrl(FILE, 'https://api.bruii.com')).toBe(
      `https://api.bruii.com${FILE}`,
    );
  });
});
