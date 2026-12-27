import { describe, it, expect } from 'vitest';
import { MergeCookiesIntoHeader, ParseCookiesFromHeader } from './CookieHelper';

describe('CookieHelper', () => {
    it('Should preserve duplicate names, empty values, and values containing equals signs', () => {
        expect(ParseCookiesFromHeader('id=api; id=root; empty=; token=a=b; =invalid; invalid')).toStrictEqual([
            { name: 'id', value: 'api' },
            { name: 'id', value: 'root' },
            { name: 'empty', value: '' },
            { name: 'token', value: 'a=b' },
        ]);
    });

    it('Should override names between sets without collapsing or reordering pairs within a set', () => {
        const native = ParseCookiesFromHeader('id=api; other=1; id=root; __proto__=native');
        const concealed = ParseCookiesFromHeader('id=custom; id=second; __proto__=; empty=');
        expect(MergeCookiesIntoHeader(native)).toBe('id=api; other=1; id=root; __proto__=native');
        expect(MergeCookiesIntoHeader(native, concealed)).toBe('other=1; id=custom; id=second; __proto__=; empty=');
    });
});
