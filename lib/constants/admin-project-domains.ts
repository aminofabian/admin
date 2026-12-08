/**
 * Admin hostname → player project URL.
 * The backend looks a project up by this URL, not by the admin host.
 * Staging admin hosts are *.serverhub.biz. Beta admin hosts are *-beta.serverhub.biz.
 */
export const ADMIN_PROJECT_DOMAINS: Record<string, string> = {
  'bitslot.serverhub.biz': 'https://staging.bitslot.cc',
  'spincash.serverhub.biz': 'https://staging.spincash.cc',
  'playltc.serverhub.biz': 'https://staging.playltc.com',
  'slothouse.serverhub.biz': 'https://staging.slothouse.io',
  'betwyn.serverhub.biz': 'https://staging.betwyn.io',
  'beastvault.serverhub.biz': 'https://staging.beastvault.io',
  'slotsyard.serverhub.biz': 'https://staging.slotsyard.com',
  'bitslot-beta.serverhub.biz': 'https://beta.bitslot.cc',
  'spincash-beta.serverhub.biz': 'https://beta.spincash.cc',
  'playltc-beta.serverhub.biz': 'https://beta.playltc.com',
  'betwyn-beta.serverhub.biz': 'https://beta.betwyn.io',
};

export function projectDomainForAdminHost(hostname: string): string | undefined {
  const host = hostname.split(':')[0].toLowerCase();
  return ADMIN_PROJECT_DOMAINS[host];
}
