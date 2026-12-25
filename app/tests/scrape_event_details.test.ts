import { describe, it, expect } from 'vitest';
import { scrapeEventDetails } from '../utils/scrapeEventDetails';

describe('audit row details', () => {
    it.each(['failed', 'cancelled', 'started'])('shows the message of a %s sync whose report holds only credentialId', (status) => {
        expect(scrapeEventDetails({ vendor: 'max', status, message: 'Invented error', report_json: { credentialId: 1 } }))
            .toBe('Invented error');
    });

    it('shows the report of a successful sync', () => {
        const report_json = { credentialId: 1, savedTransactions: 2 };
        expect(scrapeEventDetails({ vendor: 'max', status: 'success', message: 'ok', report_json }))
            .toBe(JSON.stringify(report_json, null, 2));
    });

    it('shows the body of a WhatsApp summary', () => {
        expect(scrapeEventDetails({ vendor: 'whatsapp_summary', status: 'failed', message: 'x', report_json: { body: 'Invented summary' } }))
            .toBe('Invented summary');
    });
});
