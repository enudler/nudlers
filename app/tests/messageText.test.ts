import { describe, it, expect } from 'vitest';
import { safeName } from '../utils/messageText.js';

describe('safeName', () => {
    it('removes long and separated account numbers', () => {
        expect(safeName('Joint 12345678')).toBe('Joint');
        expect(safeName('חשבון 12-345-67890 משותף')).toBe('חשבון משותף');
        expect(safeName('Savings 12 345/6')).toBe('Savings');
        expect(safeName('Card 123*456')).toBe('Card');
    });

    it('keeps a run of up to 4 digits', () => {
        expect(safeName('Max 1234')).toBe('Max 1234');
    });

    it('removes markup characters and line breaks', () => {
        expect(safeName('*My* _card_ ~x~ `y`\r\nnext')).toBe('My card x y next');
    });

    it('returns an empty string for nothing usable', () => {
        expect(safeName(null)).toBe('');
        expect(safeName(undefined)).toBe('');
        expect(safeName('123456789')).toBe('');
    });
});
