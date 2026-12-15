import { jest } from '@jest/globals';
import { lookupIp } from '../../src/services/ipEnrichment.js';
import { enrichVisitorRecord, lookupGeo, lookupWhoisSummary } from '../../src/services/visitorEnrichment.js';

describe('visitor IP enrichment guards', () => {
  test('private and malformed addresses never invoke geo or WHOIS lookups', async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn();
    try {
      expect((await lookupIp('10.0.0.1')).country).toBe('Local');
      expect((await lookupGeo('not-an-ip')).country).toBe('Local');
      expect(await lookupWhoisSummary('192.168.1.5')).toBe('');
      expect(global.fetch).not.toHaveBeenCalled();
    } finally {
      global.fetch = originalFetch;
    }
  });

  test('public geo data is normalized and visitor enrichment persists it', async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      json: async () => ({
        success: true,
        city: 'Mountain View',
        region: 'California',
        country: 'United States',
        connection: { isp: 'Example ISP', is_proxy: false },
      }),
    });
    const model = { findByIdAndUpdate: jest.fn().mockResolvedValue({}) };
    try {
      const geo = await lookupGeo('8.8.8.8');
      expect(geo.location).toBe('Mountain View, California, United States');
      expect(global.fetch.mock.calls[0][0]).toMatch(/^https:\/\//);
      await enrichVisitorRecord('click-id', model, '10.0.0.2');
      expect(model.findByIdAndUpdate).toHaveBeenCalledWith('click-id', expect.objectContaining({ country: 'Local' }));
    } finally {
      global.fetch = originalFetch;
    }
  });

  test('public fallback IP lookup uses the remote response and returns safe fallback on failure', async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn()
      .mockResolvedValueOnce({ json: async () => ({ success: true, country: 'US', city: 'Mountain View', connection: { isp: 'Example', is_proxy: true } }) })
      .mockRejectedValueOnce(new Error('offline'));
    try {
      await expect(lookupIp('8.8.4.4')).resolves.toMatchObject({ country: 'US', vpnLikely: true });
      await expect(lookupIp('1.1.1.1')).resolves.toMatchObject({ country: '—', vpnLikely: false });
      expect(global.fetch.mock.calls[0][0]).toMatch(/^https:\/\//);
    } finally {
      global.fetch = originalFetch;
    }
  });
});
