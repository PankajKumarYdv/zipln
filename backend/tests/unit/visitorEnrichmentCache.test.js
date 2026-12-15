import { jest } from '@jest/globals';

const whoisIp = jest.fn(async () => ({ Organization: 'Example Org' }));
jest.unstable_mockModule('whoiser', () => ({ whoisIp }));

const { enrichVisitorRecord, clearEnrichmentCache } = await import('../../src/services/visitorEnrichment.js');

describe('visitor enrichment cache', () => {
  afterEach(() => {
    clearEnrichmentCache();
    whoisIp.mockClear();
    jest.restoreAllMocks();
  });

  test('same-IP clicks share one geo and WHOIS lookup', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      json: async () => ({
        success: true,
        country: 'United States',
        city: 'Mountain View',
        connection: { isp: 'Example ISP' },
      }),
    });
    const update = jest.fn().mockResolvedValue({ acknowledged: true });
    const ClickModel = { findByIdAndUpdate: update };

    await Promise.all([
      enrichVisitorRecord('click-1', ClickModel, '8.8.8.8'),
      enrichVisitorRecord('click-2', ClickModel, '8.8.8.8'),
    ]);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(whoisIp).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(2);
  });
});
