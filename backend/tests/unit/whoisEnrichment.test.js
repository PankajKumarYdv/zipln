import { jest } from '@jest/globals';

const whoisIp = jest.fn();
jest.unstable_mockModule('whoiser', () => ({ whoisIp }));
const { lookupGeo, lookupWhoisSummary } = await import('../../src/services/visitorEnrichment.js');

describe('WHOIS and geo enrichment behavior', () => {
  afterEach(() => {
    whoisIp.mockReset();
  });

  test('WHOIS summary includes organization/network/location and is capped', async () => {
    whoisIp.mockResolvedValue({
      Organization: 'Example Organization\nignored line',
      NetName: 'EXAMPLE-NET',
      route: '8.8.8.0/24',
      organisation: { OrgName: 'Example Org', City: 'Mountain View', StateProv: 'CA', Country: 'US' },
    });
    const result = await lookupWhoisSummary('8.8.8.8');
    expect(result).toContain('Example Organization');
    expect(result).toContain('NetName: EXAMPLE-NET');
    expect(result).toContain('Mountain View, CA, US');

    whoisIp.mockResolvedValue({ Organization: 'x'.repeat(800) });
    expect((await lookupWhoisSummary('1.1.1.1')).length).toBe(598);
  });

  test('invalid network provider response falls back to the secondary geo service', async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn()
      .mockResolvedValueOnce({ json: async () => ({ success: false }) })
      .mockResolvedValueOnce({ json: async () => ({ status: 'success', country: 'US', city: 'Fallback City' }) });
    try {
      await expect(lookupGeo('8.8.8.8')).resolves.toMatchObject({ country: 'US', location: 'Fallback City, US' });
    } finally {
      global.fetch = originalFetch;
    }
  });
});
