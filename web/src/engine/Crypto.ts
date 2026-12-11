import { GetBytesFromBase64, GetBytesFromUTF8, GetUTF8FromBytes } from './BufferEncoder';
import { md5 } from '@noble/hashes/legacy.js';

type AesParams = AesCtrParams | AesCbcParams | AesGcmParams;

/**
 * Decode the bytes from the given {@link text} (UTF8-based) and calculate its checksum for the provided {@link algorithm}.
 */
export async function HashUTF8(algorithm: 'MD5' | 'SHA-256' | 'SHA-512', text: string): Promise<Uint8Array<ArrayBuffer>> {
    const bytes = GetBytesFromUTF8(text);
    if (algorithm === 'MD5') {
        return md5(bytes);
    } else {
        return new Uint8Array(await crypto.subtle.digest(algorithm, bytes));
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

// TODO: Try to get rid of this function ...
/**
 * OpenSSL AES-CBC decryption
 * CryptoJS use MD5 as the default hashing algorithm, but the standard can use others (SHA-256, SHA-512).
 * @param b64ciphertext - the message to decrypt, in base64 format
 * @param password - the key to use for decryption, in UTF-8 format
 * @param hashAlg - the hash algorithm to use (default: MD5)
 */
export async function OpenSSLDecrypt(b64ciphertext: string, password: string, hashAlg: 'MD5' | 'SHA-256' | 'SHA-512' = 'MD5') {

    const ctBytes = GetBytesFromBase64(b64ciphertext);

    // CryptoJS format: 'Salted__' (8 bytes) + salt (8 bytes) + ciphertext
    const saltBytes = ctBytes.slice(8, 16);
    const cipherTextBytes = ctBytes.slice(16);

    const passwordBytes = GetBytesFromUTF8(password);
    const { key, iv } = await EVPBytesToKey(32, 16, saltBytes, passwordBytes, hashAlg);

    return GetUTF8FromBytes(await DecryptAES(cipherTextBytes, key, { name: 'AES-CBC', iv }));
}

// TODO: Try to get rid of this function ...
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
    const aki: Uint8Array[] = [];

    while (iCurrentLength < keyLen + ivLen) {
        const conc = new Uint8Array([...d, ...passwordBytes, ...salt]);
        d = hashAlg === 'MD5' ? md5(conc) : new Uint8Array(await crypto.subtle.digest(hashAlg, conc));
        aki.push(d);
        iCurrentLength += d.length;
    }

    const keyiv = new Uint8Array(aki.flatMap(chunk => [...chunk]));

    return {
        key: keyiv.slice(0, keyLen),
        iv: keyiv.slice(keyLen, keyLen + ivLen)
    };
}