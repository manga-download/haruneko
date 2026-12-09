import { createCipheriv, createHash, createHmac, hkdfSync } from 'node:crypto';
import { aessiv, gcmsiv } from '@noble/ciphers/aes.js';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { xsalsa20poly1305 } from '@noble/ciphers/salsa.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Chapter, Manga } from '../providers/MangaPlugin';
import { FetchJSON } from '../platform/FetchProvider';
import { GetBytesFromHex, GetBytesFromURLBase64, GetHexFromBytes, GetURLBase64FromBytes } from '../BufferEncoder';
import { DRMProvider } from './Dilar.DRM';
import Dilar from './Dilar';

const websiteURL = 'https://dilar.tube';

vi.mock('../platform/FetchProvider', async importOriginal => ({
    ...await importOriginal<object>(),
    FetchJSON: vi.fn(),
    FetchWindowScript: vi.fn(),
}));

const bytes = (value: string) => new TextEncoder().encode(value);
const concat = (...parts: Uint8Array[]) => Buffer.concat(parts);
const prefix = (value: Uint8Array) => concat(new Uint8Array([value.length >> 8, value.length & 255]), value);
const hash = (algorithm: string, value: Uint8Array) => createHash(algorithm).update(value).digest();
const hmac = (algorithm: string, key: Uint8Array, value: Uint8Array) => createHmac(algorithm, key).update(value).digest();
const base64 = (value: Uint8Array) => GetURLBase64FromBytes(value);
const hkdf = (algorithm: string, secret: Uint8Array, salt: Uint8Array, info: string, length: number) =>
    new Uint8Array(hkdfSync(algorithm, secret, salt, bytes(info), length));

async function envelope(clientPublicKey: string, version: number, payload: JSONElement = { value: 'Dilar test', version }) {
    const client = GetBytesFromURLBase64(clientPublicKey);
    const server = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const serverPublic = new Uint8Array(await crypto.subtle.exportKey('raw', server.publicKey));
    const clientKey = await crypto.subtle.importKey('raw', client, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: clientKey }, server.privateKey, 256));
    const iv = GetBytesFromHex('00112233445566778899aabb');
    const extra = 42;
    const plaintext = bytes(JSON.stringify(payload));
    let info = `dilar.response.ecies.v${version}|${extra}`;
    let salt: Uint8Array;
    let algorithm = 'sha256';
    let nonceLength = 0;
    let keyLength = 32;
    switch (version) {
        case 1: salt = concat(client, serverPublic); break;
        case 2: salt = concat(serverPublic, client); break;
        case 3: salt = hash('sha256', concat(serverPublic, client)); break;
        case 4: salt = hash('sha256', concat(client, serverPublic, iv)); info += `|${base64(iv)}`; break;
        case 5: salt = hmac('sha256', iv, concat(serverPublic, client)); break;
        case 6: salt = hash('sha256', concat(hash('sha256', client), hash('sha256', serverPublic), iv)); info += `|${base64(iv)}`; break;
        case 7: salt = hkdf('sha256', iv, serverPublic, 'dilar.response.ecies.v7.salt', 32); break;
        case 8: salt = hash('sha256', concat(prefix(client), prefix(serverPublic), prefix(iv))); info += `|${GetHexFromBytes(iv)}`; break;
        case 9: salt = hmac('sha512', iv, concat(prefix(serverPublic), prefix(client))).subarray(0, 32); info += `|${hash('sha256', iv).toString('hex').slice(0, 16)}`; break;
        case 10: salt = hash('sha512', concat(prefix(client), prefix(serverPublic), prefix(iv))); info += `|${hash('sha512', iv).toString('hex').slice(0, 24)}`; algorithm = 'sha512'; break;
        case 11: salt = hmac('sha512', serverPublic, concat(prefix(iv), prefix(client))); info += `|${base64(hash('sha384', iv)).slice(0, 22)}`; algorithm = 'sha512'; nonceLength = 12; break;
        case 12: salt = hmac('sha512', client, concat(prefix(serverPublic), prefix(iv))).subarray(0, 32); info += `|${base64(hash('sha256', prefix(iv))).slice(0, 22)}`; algorithm = 'sha384'; nonceLength = 12; break;
        case 13: salt = hmac('sha512', client, concat(prefix(serverPublic), prefix(iv))); info += `|${base64(hash('sha512', prefix(iv))).slice(0, 22)}`; algorithm = 'sha512'; nonceLength = 12; break;
        case 14: salt = hmac('sha512', serverPublic, concat(prefix(client), prefix(iv))); info += `|${base64(hash('sha512', prefix(iv))).slice(0, 22)}`; algorithm = 'sha512'; nonceLength = 12; break;
        case 15: salt = hmac('sha512', iv, concat(prefix(client), prefix(serverPublic))); info += `|${base64(hash('sha512', concat(prefix(iv), prefix(serverPublic)))).slice(0, 22)}`; algorithm = 'sha512'; nonceLength = 12; keyLength = 64; break;
        case 16: salt = hmac('sha384', concat(client, iv), prefix(serverPublic)); info += `|${base64(hash('sha384', concat(prefix(iv), prefix(serverPublic)))).slice(0, 22)}`; algorithm = 'sha384'; nonceLength = 24; break;
        case 17: salt = hmac('sha256', concat(serverPublic, client), prefix(iv)); info += `|${base64(hash('sha256', concat(prefix(bytes('dilar.response.ecies.v17')), prefix(bytes('17')), prefix(bytes(String(extra))), prefix(serverPublic), prefix(iv))))}`; nonceLength = 24; break;
        default: throw new Error('Unsupported test version');
    }
    const material = hkdf(algorithm, secret, salt, info, keyLength + nonceLength);
    const key = material.subarray(0, keyLength);
    const nonce = nonceLength ? material.subarray(keyLength) : iv;
    const size = Buffer.alloc(4);
    size.writeUInt32BE(plaintext.length);
    const aad = version >= 12 && version <= 16
        ? hash('sha256', concat(prefix(bytes(`dilar.response.ecies.v${version}`)), prefix(bytes(String(version))), prefix(bytes(String(extra))), prefix(serverPublic), prefix(iv), prefix(size)))
        : undefined;
    let ciphertext: Uint8Array;
    let tag: Uint8Array;
    if (version <= 13) {
        const cipher = version === 13
            ? createCipheriv('chacha20-poly1305', key, nonce, { authTagLength: 16 })
            : createCipheriv('aes-256-gcm', key, nonce);
        if (aad) cipher.setAAD(aad, { plaintextLength: plaintext.length });
        ciphertext = concat(cipher.update(plaintext), cipher.final());
        tag = cipher.getAuthTag();
    } else {
        let encrypted: Uint8Array;
        if (version === 14) encrypted = gcmsiv(key, nonce, aad).encrypt(plaintext);
        else if (version === 15) encrypted = aessiv(key, aad, nonce).encrypt(plaintext);
        else if (version === 16) encrypted = xchacha20poly1305(key, nonce, aad).encrypt(plaintext);
        else encrypted = xsalsa20poly1305(key, nonce).encrypt(plaintext);
        const leadingTag = version === 15 || version === 17;
        tag = leadingTag ? encrypted.subarray(0, 16) : encrypted.subarray(encrypted.length - 16);
        ciphertext = leadingTag ? encrypted.subarray(16) : encrypted.subarray(0, encrypted.length - 16);
    }
    return { v: version, e: extra, epk: base64(serverPublic), iv: base64(iv), ct: base64(ciphertext), tag: base64(tag) };
}

describe('Dilar encrypted responses', () => {
    beforeAll(() => vi.stubGlobal('window', { crypto }));
    afterAll(() => vi.unstubAllGlobals());

    it.each(Array.from({ length: 17 }, (_, index) => index + 1))('decrypts and authenticates version %i', async version => {
        const provider = new DRMProvider(websiteURL);
        const data = await envelope(await provider.GetClientPubB64(), version);
        expect(await provider.Decrypt(data)).toEqual({ value: 'Dilar test', version });
        const tag = GetBytesFromURLBase64(data.tag);
        tag[0] ^= 1;
        await expect(provider.Decrypt({ ...data, tag: base64(tag) })).rejects.toThrow();
    });

    it('rejects unknown versions', async () => {
        const provider = new DRMProvider(websiteURL);
        const data = await envelope(await provider.GetClientPubB64(), 1);
        await expect(provider.Decrypt({ ...data, v: 18 })).rejects.toThrow('Unknown API decryption version');
    });

    it('decrypts chapter assets and rejects a wrong pass token', async () => {
        const provider = new DRMProvider(websiteURL);
        const salt = GetBytesFromHex('00112233445566778899aabbccddeeff');
        const iv = GetBytesFromHex('00112233445566778899aabb');
        const key = hkdf('sha256', bytes('pass|media'), salt, 'dilar.media.payload.v1|7', 32);
        const cipher = createCipheriv('aes-256-gcm', key, iv);
        const assets = { pages: [{ url: 'page.jpg' }], webp_pages: [] };
        const ciphertext = concat(cipher.update(bytes(JSON.stringify(assets))), cipher.final());
        const data = { v: 1, k: 'test', e: 7, s: base64(salt), iv: base64(iv), ct: base64(ciphertext), tag: base64(cipher.getAuthTag()) };
        expect(await provider.DecryptAssets(data, 'pass', 'media')).toEqual(assets);
        await expect(provider.DecryptAssets(data, 'wrong', 'media')).rejects.toThrow();
    });

    it('decrypts API responses and chapter assets using the negotiated capabilities', async () => {
        const scraper = new Dilar();
        await scraper.Initialize();
        const salt = GetBytesFromHex('00112233445566778899aabbccddeeff');
        const iv = GetBytesFromHex('00112233445566778899aabb');
        const key = hkdf('sha256', bytes('pass|media'), salt, 'dilar.media.payload.v1|7', 32);
        const cipher = createCipheriv('aes-256-gcm', key, iv);
        const ciphertext = concat(cipher.update(bytes(JSON.stringify({ pages: [{ url: 'page.jpg' }] }))), cipher.final());
        const assets = { v: 1, k: 'test', e: 7, s: base64(salt), iv: base64(iv), ct: base64(ciphertext), tag: base64(cipher.getAuthTag()) };
        vi.mocked(FetchJSON).mockImplementation(async request => {
            expect(request.headers.get('X-Crypto-Caps')).toBe('1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17');
            const client = request.headers.get('X-DH-Pub');
            if (request.url.endsWith('/unlock/free')) {
                expect(request.headers.get('Content-Type')).toBe('application/json');
                return envelope(client, 17, { token: 'pass' });
            }
            expect(request.headers.get('X-Unlock-Free-Chapter')).toBe('pass');
            return envelope(client, 16, { storage_key: 'team/release', media_token: 'media', assets_enc: assets });
        });
        const manga = new Manga(scraper, undefined, 'series', 'Series');
        const chapter = new Chapter(scraper, manga, 'chapter', 'Chapter');
        const pages = await scraper.FetchPages(chapter);
        expect(pages).toHaveLength(1);
        expect(pages[0].Link.href).toBe('https://dilar.tube/uploads/releases/team/release/hq/page.jpg?t=media');
        expect(FetchJSON).toHaveBeenCalledTimes(2);
    });

    it('accepts both plaintext and encrypted series responses', async () => {
        const scraper = new Dilar();
        await scraper.Initialize();
        const series = { id: '123', title: 'Series' };
        vi.mocked(FetchJSON).mockResolvedValueOnce(series).mockImplementationOnce(async request =>
            envelope(request.headers.get('X-DH-Pub'), 7, series));
        const url = 'https://dilar.tube/series/123/series';
        expect((await scraper.FetchManga(undefined, url)).Title).toBe('Series');
        expect((await scraper.FetchManga(undefined, url)).Identifier).toBe('123');
    });
});
