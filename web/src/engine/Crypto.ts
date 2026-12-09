import { GetBytesFromBase64, GetBytesFromUTF8, GetUTF8FromBytes } from './BufferEncoder';

type AesParams = AesCtrParams | AesCbcParams | AesGcmParams;

/**
 * Decode the bytes from the given {@link text} (UTF8-based) and calculate its checksum for the provided {@link algorithm}.
 * Do not use if text is converted from an arbitrary byte array : bytes may not match UTF8 !
 */
export async function HashUTF8(algorithm: 'MD5' | 'SHA-256' | 'SHA-512' | 'SHA-384', text: string): Promise<Uint8Array<ArrayBuffer>> {
    return await HashBytes(algorithm, GetBytesFromUTF8(text));
}

/**
 * Decode the bytes from the given {@link buffer} and calculate its checksum for the provided {@link algorithm}.
 */
export async function HashBytes(algorithm: 'MD5' | 'SHA-256' | 'SHA-384' | 'SHA-512', buffer: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
    if (algorithm === 'MD5') {
        return MD5(buffer);
    } else {
        return new Uint8Array(await crypto.subtle.digest(algorithm, buffer));
    }
}

/**
 * Perform a byte-wise XOR operation for the given {@link bytes} with the provided {@link key}.
 * When the size of the {@link bytes} exceeds the size of the {@link key}, the {@link key} is repeated.
 */
export function XOR(bytes: Uint8Array, key: Uint8Array): Uint8Array<ArrayBuffer> {
    return bytes.map((byte, index) => byte ^ key[index % key.length]);
}

/**
 * Decrypts binary data using AES by importing raw key data with the matching algorithm identifier.
 * @param encrypted - The encrypted binary data to decrypt.
 * @param keyData - The raw key material as a `BufferSource`.
 * @param algorithm - The AES parameters (e.g., CBC, GCM, CTR configuration).
 * @returns A promise that resolves to an `ArrayBuffer` containing the decrypted data.
 */
export async function DecryptAES(encrypted: BufferSource, keyData: BufferSource, algorithm: AesParams): Promise<ArrayBuffer> {
    const key = await crypto.subtle.importKey('raw', keyData, algorithm.name, false, ['decrypt']);
    return crypto.subtle.decrypt(algorithm, key, encrypted);
}

/**
 * CryptoJS implementation of OpenSSL AES decryption. It uses MD5 for hashing.
 * @param b64ciphertext - the message to decrypt, in base64 format
 * @param password - the key to use for decryption, in UTF-8 format
 */
export async function CryptoJSAesDecrypt(b64ciphertext: string, password: string) {
    const ctBytes = GetBytesFromBase64(b64ciphertext);

    // CryptoJS format: 'Salted__' (8 bytes) + salt (8 bytes) + ciphertext
    const saltBytes = ctBytes.slice(8, 16);
    const cipherTextBytes = ctBytes.slice(16);

    const passwordBytes = GetBytesFromUTF8(password);
    const { key, iv } = await EVPBytesToKey(32, 16, saltBytes, passwordBytes);

    return GetUTF8FromBytes(await DecryptAES(cipherTextBytes, key, { name: 'AES-CBC', iv: iv }));
}

/**
 * Standard implementation of OpenSSL's EVP_BytesToKey key derivation function
 * CryptoJS use MD5 as the default hashing algorithm, but the standard can use others (SHA-256, SHA-512).
 * @param keyLen - key length in bytes
 * @param ivLen - initialization vector length in bytes
 * @param salt - the salt bytes
 * @param passwordBytes - the password bytes
 * @param hashAlg - hash algorithm to use (default: MD5)
 */
async function EVPBytesToKey(keyLen: number, ivLen: number, salt: Uint8Array, passwordBytes: Uint8Array, hashAlg: 'MD5' | 'SHA-256' | 'SHA-512' = 'MD5'): Promise<{ key: Uint8Array<ArrayBuffer>, iv: Uint8Array<ArrayBuffer> }> {
    let d = new Uint8Array(0);

    let iCurrentLength = 0;
    let aki: Uint8Array[] = [];

    while (iCurrentLength < keyLen + ivLen) {
        const conc = new Uint8Array(d.length + passwordBytes.length + salt.length);
        conc.set(d, 0);
        conc.set(passwordBytes, d.length);
        conc.set(salt, d.length + passwordBytes.length);

        d = await HashBytes(hashAlg, conc);
        aki.push(d);
        iCurrentLength += d.length;
    }

    let keyiv = new Uint8Array(iCurrentLength);
    let pos = 0;
    for (let chunk of aki) {
        keyiv.set(chunk, pos);
        pos += chunk.length;
    }

    return {
        key: keyiv.slice(0, keyLen),
        iv: keyiv.slice(keyLen, keyLen + ivLen)
    };
}

/**
 * Generates an MD5 hash of the provided data.
 * TODO: Use library instead of re-implementing MD5 algorithm
 * @param data - The input byte array to hash.
 * @returns A `Uint8Array` containing the 16-byte MD5 hash.
 */
function MD5(data: Uint8Array): Uint8Array<ArrayBuffer> {
    // Standard MD5 block constants and transformation logic
    function safeAdd(x: number, y: number): number {
        const lsw = (x & 0xffff) + (y & 0xffff);
        const msw = (x >> 16) + (y >> 16) + (lsw >> 16);
        return msw << 16 | lsw & 0xffff;
    }
    function bitRotateLeft(num: number, cnt: number): number {
        return num << cnt | num >>> 32 - cnt;
    }
    function md5cmn(q: number, a: number, b: number, x: number, s: number, t: number): number {
        return safeAdd(bitRotateLeft(safeAdd(safeAdd(a, q), safeAdd(x, t)), s), b);
    }
    function md5ff(a: number, b: number, c: number, d: number, x: number, s: number, t: number): number {
        return md5cmn(b & c | ~b & d, a, b, x, s, t);
    }
    function md5gg(a: number, b: number, c: number, d: number, x: number, s: number, t: number): number {
        return md5cmn(b & d | c & ~d, a, b, x, s, t);
    }
    function md5hh(a: number, b: number, c: number, d: number, x: number, s: number, t: number): number {
        return md5cmn(b ^ c ^ d, a, b, x, s, t);
    }
    function md5ii(a: number, b: number, c: number, d: number, x: number, s: number, t: number): number {
        return md5cmn(c ^ (b | ~d), a, b, x, s, t);
    }

    // Convert Uint8Array to little-endian 32-bit words
    const nBytes = data.length;
    const nWords = ((nBytes + 8 >> 6) + 1) * 16;
    const x = new Int32Array(nWords);
    for (let i = 0; i < nBytes; i++) {
        x[i >> 2] |= (data[i] & 0xff) << i % 4 * 8;
    }
    x[nBytes >> 2] |= 0x80 << nBytes % 4 * 8;
    x[nWords - 2] = nBytes * 8;

    let a = 1732584193;
    let b = -271733879;
    let c = -1732584194;
    let d = 271733878;

    for (let i = 0; i < x.length; i += 16) {
        const oldA = a, oldB = b, oldC = c, oldD = d;

        // Round 1 (FF)
        a = md5ff(a, b, c, d, x[i], 7, -680876936);
        d = md5ff(d, a, b, c, x[i + 1], 12, -389564586);
        c = md5ff(c, d, a, b, x[i + 2], 17, 606105819);
        b = md5ff(b, c, d, a, x[i + 3], 22, -1044525330);
        a = md5ff(a, b, c, d, x[i + 4], 7, -176418897);
        d = md5ff(d, a, b, c, x[i + 5], 12, 1200080426);
        c = md5ff(c, d, a, b, x[i + 6], 17, -1473231341);
        b = md5ff(b, c, d, a, x[i + 7], 22, -45705983);
        a = md5ff(a, b, c, d, x[i + 8], 7, 1770035416);
        d = md5ff(d, a, b, c, x[i + 9], 12, -1958414417);
        c = md5ff(c, d, a, b, x[i + 10], 17, -42063);
        b = md5ff(b, c, d, a, x[i + 11], 22, -1990404162);
        a = md5ff(a, b, c, d, x[i + 12], 7, 1804603682);
        d = md5ff(d, a, b, c, x[i + 13], 12, -40341101);
        c = md5ff(c, d, a, b, x[i + 14], 17, -1502002290);
        b = md5ff(b, c, d, a, x[i + 15], 22, 1236535329);

        // Round 2 (GG)
        a = md5gg(a, b, c, d, x[i + 1], 5, -165796510);
        d = md5gg(d, a, b, c, x[i + 6], 9, -1069501632);
        c = md5gg(c, d, a, b, x[i + 11], 14, 643717713);
        b = md5gg(b, c, d, a, x[i], 20, -373897302);
        a = md5gg(a, b, c, d, x[i + 5], 5, -701558691);
        d = md5gg(d, a, b, c, x[i + 10], 9, 38016083);
        c = md5gg(c, d, a, b, x[i + 15], 14, -660478335);
        b = md5gg(b, c, d, a, x[i + 4], 20, -405537848);
        a = md5gg(a, b, c, d, x[i + 9], 5, 568446438);
        d = md5gg(d, a, b, c, x[i + 14], 9, -1019803690);
        c = md5gg(c, d, a, b, x[i + 3], 14, -187363961);
        b = md5gg(b, c, d, a, x[i + 8], 20, 1163531501);
        a = md5gg(a, b, c, d, x[i + 13], 5, -1444681467);
        d = md5gg(d, a, b, c, x[i + 2], 9, -51403784);
        c = md5gg(c, d, a, b, x[i + 7], 14, 1735328473);
        b = md5gg(b, c, d, a, x[i + 12], 20, -1926607734);

        // Round 3 (HH)
        a = md5hh(a, b, c, d, x[i + 5], 4, -378558);
        d = md5hh(d, a, b, c, x[i + 8], 11, -2022574463);
        c = md5hh(c, d, a, b, x[i + 11], 16, 1839030562);
        b = md5hh(b, c, d, a, x[i + 14], 23, -35309556);
        a = md5hh(a, b, c, d, x[i + 1], 4, -1530992060);
        d = md5hh(d, a, b, c, x[i + 4], 11, 1272893353);
        c = md5hh(c, d, a, b, x[i + 7], 16, -155497632);
        b = md5hh(b, c, d, a, x[i + 10], 23, -1094730640);
        a = md5hh(a, b, c, d, x[i + 13], 4, 681279174);
        d = md5hh(d, a, b, c, x[i], 11, -358537222);
        c = md5hh(c, d, a, b, x[i + 3], 16, -722521979);
        b = md5hh(b, c, d, a, x[i + 6], 23, 76029189);
        a = md5hh(a, b, c, d, x[i + 9], 4, -640364487);
        d = md5hh(d, a, b, c, x[i + 12], 11, -421815835);
        c = md5hh(c, d, a, b, x[i + 15], 16, 530742520);
        b = md5hh(b, c, d, a, x[i + 2], 23, -995338651);

        // Round 4 (II)
        a = md5ii(a, b, c, d, x[i], 6, -198630844);
        d = md5ii(d, a, b, c, x[i + 7], 10, 1126891415);
        c = md5ii(c, d, a, b, x[i + 14], 15, -1416354905);
        b = md5ii(b, c, d, a, x[i + 5], 21, -57434055);
        a = md5ii(a, b, c, d, x[i + 12], 6, 1700485571);
        d = md5ii(d, a, b, c, x[i + 3], 10, -1894986606);
        c = md5ii(c, d, a, b, x[i + 10], 15, -1051523);
        b = md5ii(b, c, d, a, x[i + 1], 21, -2054922799);
        a = md5ii(a, b, c, d, x[i + 8], 6, 1873313359);
        d = md5ii(d, a, b, c, x[i + 15], 10, -30611744);
        c = md5ii(c, d, a, b, x[i + 6], 15, -1560198380);
        b = md5ii(b, c, d, a, x[i + 13], 21, 1309151649);
        a = md5ii(a, b, c, d, x[i + 4], 6, -145523070);
        d = md5ii(d, a, b, c, x[i + 11], 10, -1120210379);
        c = md5ii(c, d, a, b, x[i + 2], 15, 718787259);
        b = md5ii(b, c, d, a, x[i + 9], 21, -343485551);

        a = safeAdd(a, oldA);
        b = safeAdd(b, oldB);
        c = safeAdd(c, oldC);
        d = safeAdd(d, oldD);
    }

    // Convert state words to a little-endian Uint8Array (16 bytes)
    const result = new Uint8Array(16);
    const words = [a, b, c, d];
    for (let i = 0; i < 4; i++) {
        const w = words[i];
        result[i * 4] = w & 0xff;
        result[i * 4 + 1] = w >> 8 & 0xff;
        result[i * 4 + 2] = w >> 16 & 0xff;
        result[i * 4 + 3] = w >>> 24 & 0xff;
    }
    return result;
}