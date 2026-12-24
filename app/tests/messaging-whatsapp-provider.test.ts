import { describe, it, expect, vi, beforeEach } from 'vitest';
import { whatsappProvider } from '../utils/messaging/whatsappProvider.js';
import { sendWhatsAppMessage } from '../utils/whatsapp.js';

vi.mock('../utils/logger.js', () => ({
    default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

vi.mock('../utils/whatsapp.js', () => ({
    sendWhatsAppMessage: vi.fn(async () => ({ success: true, sent: 1, total: 1 })),
}));

const settings = { whatsapp_to: '972501234567' };

describe('whatsappProvider.send', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('adds only the primary link as a line of text', async () => {
        await whatsappProvider.send({
            body: 'locked',
            purpose: 'restart_notify',
            actions: [
                { label: 'Unlock', url: 'https://nudlers.example.com/?unlock=1' },
                { label: 'Open', url: 'https://nudlers.example.com/' },
            ],
        }, settings);

        expect(sendWhatsAppMessage).toHaveBeenCalledWith({
            to: '972501234567',
            body: 'locked\nUnlock: https://nudlers.example.com/?unlock=1',
        });
    });

    it('leaves the body unchanged without actions', async () => {
        await whatsappProvider.send({ body: 'locked', purpose: 'restart_notify' }, settings);

        expect(sendWhatsAppMessage).toHaveBeenCalledWith({ to: '972501234567', body: 'locked' });
    });
});
