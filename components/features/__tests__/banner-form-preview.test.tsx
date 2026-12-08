import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BannerForm } from '../banner-form';
import { resolveBannerImageUrl } from '@/lib/utils/banner-image';
import type { Banner } from '@/types';

const banner: Banner = {
  id: 1,
  title: 'Welcome',
  banner_type: 'PROMOTIONAL',
  banner_category: 'DESKTOP',
  web_banner: '/media/banners/admin/web/1000001601_HMWgikK.jpg',
  mobile_banner: null,
  banner_thumbnail: null,
  redirect_url: null,
  is_active: true,
  project: 1,
  created_by: 1,
  created: '2026-11-30T00:00:00Z',
  modified: '2026-11-30T00:00:00Z',
};

describe('BannerForm existing image preview', () => {
  it('loads the current web banner from the host that serves media', () => {
    render(
      <BannerForm onSubmit={async () => {}} onCancel={() => {}} initialData={banner} />,
    );

    const preview = screen.getByAltText('Web banner preview (desktop)');
    expect(preview).toHaveAttribute(
      'src',
      resolveBannerImageUrl(banner.web_banner),
    );
    expect(preview.getAttribute('src')).toMatch(/^https:\/\/.+\/media\/banners\/admin\/web\/1000001601_HMWgikK\.jpg$/);
  });
});
