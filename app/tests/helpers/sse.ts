import { vi } from 'vitest';

/** A response object that records the server-sent events written to it. */
export function createSseResponse() {
    const events: { event: string; data: any }[] = [];
    let pending = '';
    const res: any = {
        finished: false,
        setHeader: vi.fn(),
        flushHeaders: vi.fn(),
        on: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn().mockReturnThis(),
        write: vi.fn((chunk: string) => {
            if (chunk.startsWith('event: ')) pending = chunk.slice(7).trim();
            else events.push({ event: pending, data: JSON.parse(chunk.slice(6)) });
        }),
        end: vi.fn(() => { res.finished = true; })
    };
    const find = (name: string) => events.filter(e => e.event === name).map(e => e.data);
    return { res, events, find };
}
