import { describe, expect, it } from 'vitest';
import { GetHexFromBytes, GetBytesFromHex } from './BufferEncoder';
import * as testee from './Crypto';

// TODO: ⚠️ Use constant expected values instead of using business logic to calculate expected values

describe('Hashing', () => {

    it('Should properly hash a string using SHA-256', async () => {
        const hash = await testee.HashUTF8('SHA-256', 'abc');
        expect(GetHexFromBytes(hash)).toBe('ba7816bf8f01cfea414140de5dae2223' + 'b00361a396177a9cb410ff61f20015ad');
    });

    it('Should properly hash a string using SHA-512', async () => {
        const hash = await testee.HashUTF8('SHA-512', 'abc');
        expect(GetHexFromBytes(hash)).toBe('ddaf35a193617abacc417349ae204131' + '12e6fa4e89a97ea20a9eeee64b55d39a' + '2192992a274fc1a836ba3c23a3feebbd' + '454d4423643ce80e2a9ac94fa54ca49f');
    });

    it('Should properly hash a string using SHA-384', async () => {
        const hash = await testee.HashUTF8('SHA-384', 'abc');
        expect(GetHexFromBytes(hash)).toBe('cb00753f45a35e8bb5a03d699ac65007' + '272c32ab0eded1631a8b605a43ff5bed' + '8086072ba1e7cc2358baeca134c825a7');
    });

    it('Should properly hash a string using MD5', async () => {
        const hash = await testee.HashUTF8('MD5', 'hello');
        expect(GetHexFromBytes(hash)).toBe('5d41402abc4b2a76b9719d911017c592');
    });

    it.each([
        ['MD5', '67b3a93098ee9c36059279af0289cd41'],
        ['SHA-256', '0f8e37c5c4a02cc49e467bbcba020bed0e0417161306a474ebf4e45a24b5f91c'],
        ['SHA-384', '1098c384887b910407f4f054a844ee37b9f59c65866962093d8e287f38623f6e74ee7dcfc3e9af9a60ca2a8f28dd4f93'],
        ['SHA-512', 'ffb677f755472ea52c2125f84b38119605bad9eb22f22451b7ec0e047a37dc2cb9241d9e4d83fa3e2c4cddfe73487fc3e8c54c1a4c9acff3dbca6c565fb23956'],
    ] as const)('Should properly hash a string using %s', async (algorithm, expected) => {
        const bytes = new Uint8Array([0x00, 0x80, 0xff, 0xc3]);
        expect(GetHexFromBytes(await testee.HashBytes(algorithm, bytes))).toBe(expected);
    });
});

describe('CryptoJSAesDecrypt (OpenSSL AES Decrypt with MD5 hashing)', () => {
    it.each([
        ['U2FsdGVkX1+A/wIDBAUGB3R/m3poaCa7oCBb+4gwAmy+K5Ph07p3PpfmKlVNiGcd', 'password', 'Hello, CryptoJS!'],
        ['U2FsdGVkX18xMjM0NTY3OBkgsIqOSxFxiliG3pO9bAwYsFygz9RQ7VSMEDvdQvHH', 'nYTInq9MwR4pWa8yeXtu/2iO3t9nGP65WHpWEvqpEdU=', '{"imgList":["page.jpg"]}'],
        ['U2FsdGVkX18AAQIDgP/+f5Fo5EHxnZmtJNv1cRH10HRIsQejknLiTUiPH2iAMwkF', 'p\u00e4\u{1f512}', 'Hello \u4e16\u754c\u{1f30d}'],
    ])('Should decrypt formatted ciphertext', async (ciphertext, password, expected) => {
        expect(await testee.CryptoJSAesDecrypt(ciphertext, password)).toBe(expected);
    });

    it('Should reject a wrong password', async () => {
        await expect(testee.CryptoJSAesDecrypt('U2FsdGVkX1+A/wIDBAUGB3R/m3poaCa7oCBb+4gwAmy+K5Ph07p3PpfmKlVNiGcd', 'wrong password')).rejects.toThrow();
    });

    it('Should reject invalid base64', async () => {
        await expect(testee.CryptoJSAesDecrypt('not base64!', 'password')).rejects.toThrow();
    });
});

describe('Xor', () => {

    it('should XOR source with key', () => {
        const result = testee.XOR(new Uint8Array([0xff, 0x00, 0xaa, 0x55]), new Uint8Array([0x0f, 0xf0]));
        expect(Array.from(result)).toEqual([0xf0, 0xf0, 0xa5, 0xa5]);
    });

    it('should XOR source with repeated key', () => {
        const result = testee.XOR(new Uint8Array([1, 2, 3, 4, 5]), new Uint8Array([1]));
        expect(Array.from(result)).toEqual([0, 3, 2, 5, 4]);
    });
});

describe('AESEncrypt & AESDecrypt', () => {

    describe('AES-CBC', () => {

        it('decrypts AES-128-CBC (WebCrypto/PKCS#7) (self-test with known values)', async () => {
            const key = GetBytesFromHex('2b7e151628aed2a6abf7158809cf4f3c');
            const iv = GetBytesFromHex('000102030405060708090a0b0c0d0e0f');
            const ciphertext = GetBytesFromHex('7649abac8119b246cee98e9b12e9197d' + '8964e0b149c10b7b682e6e39aaeb731c');

            const decrypted = new Uint8Array(await testee.DecryptAES(ciphertext, key, { name: 'AES-CBC', iv }),);
            expect(decrypted).toEqual(GetBytesFromHex('6bc1bee22e409f96e93d7e117393172a'),);
        });

        it('decrypts AES-256-CBC (WebCrypto/PKCS#7) (self-test with known values)', async () => {
            const key = GetBytesFromHex('603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4');
            const iv = GetBytesFromHex('000102030405060708090a0b0c0d0e0f');
            const ciphertext = GetBytesFromHex('f58c4c04d6e5f1ba779eabfb5f7bfbd6485a5c81519cf378fa36d42b8547edc0');

            //compare against Webcrypto values and not NIST (Webcrypto forces padding)
            const cryptokey = await crypto.subtle.importKey('raw', key, { name: 'AES-CBC' }, false, ['decrypt']);
            const expected = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, cryptokey, ciphertext));

            const decrypted = new Uint8Array(await testee.DecryptAES(ciphertext, key, { name: 'AES-CBC', iv }));
            expect(decrypted).toEqual(expected);
        });
    });

    describe('AES-GCM', () => {

        it('decrypts using the NIST AES-128-GCM test vector', async () => {
            const key = GetBytesFromHex('00000000000000000000000000000000');
            const iv = GetBytesFromHex('000000000000000000000000');
            const ciphertext = GetBytesFromHex('58e2fccefa7e3061367f1d57a4e7455a');

            const decrypted = new Uint8Array(await testee.DecryptAES(ciphertext.buffer, key, { name: 'AES-GCM', iv, tagLength: 128 }));
            expect(decrypted).toEqual(new Uint8Array());
        });

        it('decrypts using the NIST AES-256-GCM test vector', async () => {
            const key = GetBytesFromHex('0000000000000000000000000000000000000000000000000000000000000000');
            const iv = GetBytesFromHex('000000000000000000000000');
            const ciphertext = GetBytesFromHex('530f8afbc74536b9a963b4f1c4cb738b');

            const decrypted = new Uint8Array(await testee.DecryptAES(ciphertext.buffer, key, { name: 'AES-GCM', iv, tagLength: 128 }));
            expect(decrypted).toEqual(new Uint8Array());
        });
    });
});