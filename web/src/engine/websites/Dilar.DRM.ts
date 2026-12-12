import { gcmsiv, aessiv } from '@noble/ciphers/aes.js';
import { chacha20poly1305, xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { xsalsa20poly1305 } from '@noble/ciphers/salsa.js';
import { GetBytesFromURLBase64, GetBytesFromUTF8, GetHexFromBytes, GetURLBase64FromBytes, GetUTF8FromBytes } from '../BufferEncoder';
import { AddAntiScrapingDetection, FetchRedirection } from '../platform/AntiScrapingDetection';
import { FetchJSON, FetchWindowScript } from '../platform/FetchProvider';
import { RandomHex } from '../Random';

type EncryptionScheme = {
    salt: Uint8Array<ArrayBuffer>;
    infoString: string;
    hash: string;
    deriveNonce: Boolean;
    aad?: Uint8Array<ArrayBuffer>;
    cipher?: 'chacha20poly1305' | 'gcmsiv' | 'aessiv' | 'xchacha20poly1305' | 'xsalsa20poly1305';
    keyBytes: number;
    nonceBytes: number;
};

type APIPage = {
    url: string;
};

export type APIPages = {
    pages: APIPage[];
    webp_pages: APIPage[];
    storage_key: string;
    media_token: string;
    assets_enc?: MediaEnvelope;
};

type MediaEnvelope = {
    v: number;
    k: string;
    e: number;
    s: string;
    iv: string;
    ct: string;
    tag: string;
};

export type EncryptedResult = {
    /** Encryption Version */
    v: number;
    /** Extra Parameter */
    e: number;
    /** Ephemeral PublicKey (from server) */
    epk: string;
    /** Initialization Vector */
    iv: string;
    /** Cipher Text */
    ct: string;
    /** Tag (for AES-GCM) */
    tag: string;
};

//Dilar token stored in localStorage
type DilarToken = {
    token: string;
    expires: number;
};

AddAntiScrapingDetection(async invoke => invoke(`
    new Promise((resolve, reject) => {
        document.head.replaceChildren();
        document.body.innerHTML= '';

        if(window.location.hash) {
            document.body.innerHTML = window.location.hash;
            return resolve(${FetchRedirection.None});
        }
        document.body.innerHTML = '<div id="cf-turnstile" style="display: grid; height: 100vh; place-items: center;"></div>';
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.onerror = reject;
        script.onload = () => window.turnstile.render('#cf-turnstile', {
            action: 'enroll',
            'sitekey': '0x4AAAAAAEQyio_o4cNnKyUn',
            'callback': token => {
                window.location.hash = token;
                resolve(${FetchRedirection.Automatic});
                setTimeout(() => window.location.reload(), 500);
            },
            'before-interactive-callback': () => resolve(${FetchRedirection.Interactive}),
        });
        document.head.appendChild(script);
    });

`), /^https:\/\/dilar\.tube\/reader\//);

export class DRMProvider {

    private CURVE_NAME = 'P-256';
    private ecKeyPair: Promise<CryptoKeyPair>;
    private clientPublicKeyBytes: Promise<Uint8Array<ArrayBuffer>>;
    private enrollToken: DilarToken = undefined;

    constructor(private readonly websiteURL: string) {
        this.ecKeyPair = window.crypto.subtle.generateKey({ name: 'ECDH', namedCurve: this.CURVE_NAME, }, true, ['deriveKey', 'deriveBits']);
        this.clientPublicKeyBytes = this.ecKeyPair.then(async (keyPair) => {
            return new Uint8Array(await window.crypto.subtle.exportKey('raw', keyPair.publicKey));
        });
    }

    private CheckTokenValidity(): boolean {
        return this.enrollToken?.expires && this.enrollToken.expires > Date.now() / 1000;
    }

    public async GetClientToken(enforce: boolean = false): Promise<string | undefined> {
        if (!enforce) return this.enrollToken?.token ?? undefined;

        if (this.CheckTokenValidity()) return this.enrollToken.token;

        // Fetch the token from localStorage if available and valid
        const { token, expiresAt: expires } = await FetchWindowScript<{ token: string, expiresAt: number }>(new Request(this.websiteURL), `JSON.parse(localStorage.getItem('dilar.client.credential') ?? '{}')`);
        this.enrollToken = { token, expires };

        if (this.CheckTokenValidity()) return this.enrollToken.token;

        //if nothing worked, turnstile + enroll request
        const turnstile = await FetchWindowScript<string>(new Request(new URL('/reader/', this.websiteURL)), `window.location.hash.slice(1)`);
        //console.log(`Turnstile token: ${turnstile}`);

        //send enroll request to get the client token
        const { token: tokenBis, expires_at } = await FetchJSON<{ token: string, expires_at: number }>(new Request(new URL('/api/enroll', this.websiteURL), {
            credentials: 'include',
            method: 'POST',
            headers: {
                Referer: this.websiteURL,
                Origin: this.websiteURL,
                'Sec-Fetch-Site': 'same-origin',
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                device: {
                    v: 1,
                    fp: RandomHex(32),
                    fpx: {
                        audio: RandomHex(8),
                        canvas: RandomHex(8),
                        fonts: RandomHex(8),
                        hw: RandomHex(8),
                        lang: RandomHex(8),
                        screen: RandomHex(8),
                        tz: RandomHex(8),
                        webgl: RandomHex(8)
                    },
                    sig: {
                        hl: false,
                        np: false,
                        pm: false,
                        swr: false,
                        vis: 'visible',
                        wd: false
                    }
                }, turnstile
            })
        }));
        this.enrollToken = { token: tokenBis, expires: expires_at };

        return this.enrollToken.token;
    }

    /**
     * Retrieves the base64url-encoded raw client public key to send to the server.
     */
    public async GetClientPubB64(): Promise<string> {
        return GetURLBase64FromBytes(await this.clientPublicKeyBytes);
    }

    private ToBigEndian16(n: number): Uint8Array {
        return new Uint8Array([n >> 8 & 0xFF, n & 0xFF]);
    }

    private LengthPrefixed(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
        return this.ConcatBuffers(this.ToBigEndian16(bytes.length), bytes);
    }

    private ToBigEndian32(n: number): Uint8Array {
        return new Uint8Array([
            n >>> 24 & 0xff,
            n >>> 16 & 0xff,
            n >>> 8 & 0xff,
            n & 0xff
        ]);
    }

    public IsEncryptedResult(data: JSONElement): data is EncryptedResult {
        return typeof data === 'object' && data !== null && !Array.isArray(data)
            && typeof data.v === 'number' && typeof data.e === 'number'
            && typeof data.epk === 'string' && typeof data.iv === 'string'
            && typeof data.ct === 'string' && typeof data.tag === 'string';
    }

    private async HMAC(keyBytes: Uint8Array<ArrayBuffer>, dataBytes: Uint8Array<ArrayBuffer>, algorithm: string = 'SHA-256'): Promise<Uint8Array<ArrayBuffer>> {
        const cryptoKey = await window.crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: { name: algorithm } }, false, ['sign']);
        const signature = await window.crypto.subtle.sign('HMAC', cryptoKey, dataBytes);
        return new Uint8Array(signature);
    }

    private async HKDF(ikm: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, length: number, algorithm: string = 'SHA-256'): Promise<Uint8Array<ArrayBuffer>> {
        const keyMaterial = await window.crypto.subtle.importKey('raw', ikm, { name: 'HKDF' }, false, ['deriveBits']);
        const derivedBits = await window.crypto.subtle.deriveBits(
            {
                name: 'HKDF',
                hash: algorithm,
                salt: salt,
                info: info,
            } as HkdfParams,
            keyMaterial,
            length * 8
        );

        return new Uint8Array(derivedBits);
    }

    // BufferSourceFromUint8 omitted to preserve original typings and avoid SharedArrayBuffer issues.

    private async AAD(label: string, versionNumber: number, extraData: number, serverPubRaw: Uint8Array<ArrayBuffer>, iv: Uint8Array<ArrayBuffer>, ctSize: number): Promise<Uint8Array<ArrayBuffer>> {

        const labelBytes = GetBytesFromUTF8(label);
        const version = GetBytesFromUTF8(String(versionNumber));
        const e = GetBytesFromUTF8(String(extraData));
        const size = this.ToBigEndian32(ctSize);

        const combinedBytes = this.ConcatBuffers(
            this.ToBigEndian16(labelBytes.length),
            labelBytes,
            this.ToBigEndian16(version.length),
            version,
            this.ToBigEndian16(e.length),
            e,
            this.ToBigEndian16(serverPubRaw.length),
            serverPubRaw,
            this.ToBigEndian16(iv.length),
            iv,
            this.ToBigEndian16(size.length),
            size
        );

        return new Uint8Array(await crypto.subtle.digest('SHA-256', combinedBytes));
    }

    private async ClientKeyedSalt(serverPubRaw: Uint8Array<ArrayBuffer>, iv: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
        return await this.HMAC(await this.clientPublicKeyBytes, this.ConcatBuffers(
            this.ToBigEndian16(serverPubRaw.length),
            serverPubRaw,
            this.ToBigEndian16(iv.length),
            iv
        ), 'SHA-512');
    }

    private async ServerKeyedSalt(serverPubRaw: Uint8Array<ArrayBuffer>, iv: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
        const clientPub = await this.clientPublicKeyBytes;
        return await this.HMAC(serverPubRaw, this.ConcatBuffers(
            this.ToBigEndian16(clientPub.length),
            clientPub,
            this.ToBigEndian16(iv.length),
            iv
        ), 'SHA-512');
    }

    private async IvKeyedSalt(serverPubRaw: Uint8Array<ArrayBuffer>, iv: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
        const clientPub = await this.clientPublicKeyBytes;
        return await this.HMAC(iv, this.ConcatBuffers(
            this.ToBigEndian16(clientPub.length),
            clientPub,
            this.ToBigEndian16(serverPubRaw.length),
            serverPubRaw
        ), 'SHA-512');
    }

    /**
     * Decrypts the incoming ECIES response payload.
     */
    public async Decrypt<T extends JSONElement>(data: EncryptedResult): Promise<T> {

        const { e: extraParameter, v: version, ct: cipherText, epk, iv, tag } = data;
        const { privateKey } = await this.ecKeyPair;

        const clientPublicBytes = await this.clientPublicKeyBytes;
        const initializationVector = GetBytesFromURLBase64(iv);
        const ephemeralKeyBytes = GetBytesFromURLBase64(epk);

        const importedPeerKey = await crypto.subtle.importKey('raw', ephemeralKeyBytes, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
        const sharedSecretBits = await crypto.subtle.deriveBits({ name: 'ECDH', public: importedPeerKey }, privateKey, 256);

        const scheme: EncryptionScheme = {
            hash: 'SHA-256',
            deriveNonce: false,
            salt: undefined,
            infoString: `dilar.response.ecies.v${version}|${extraParameter}`,
            keyBytes: 32,
            nonceBytes: 12
        };

        switch (version) {
            case 1: {
                scheme.salt = this.ConcatBuffers(clientPublicBytes, ephemeralKeyBytes);
                break;
            }
            case 2: {
                scheme.salt = this.ConcatBuffers(ephemeralKeyBytes, clientPublicBytes);
                break;
            }
            case 3: {
                scheme.salt = new Uint8Array(await crypto.subtle.digest('SHA-256', this.ConcatBuffers(ephemeralKeyBytes, clientPublicBytes)));
                break;
            }
            case 4: {
                scheme.salt = new Uint8Array(await crypto.subtle.digest('SHA-256', this.ConcatBuffers(clientPublicBytes, ephemeralKeyBytes, initializationVector)));
                scheme.infoString += `|${GetURLBase64FromBytes(initializationVector)}`;
                break;
            }
            case 5: {
                scheme.salt = await this.HMAC(initializationVector, this.ConcatBuffers(ephemeralKeyBytes, clientPublicBytes));
                break;
            }
            case 6: {
                const hashClient = new Uint8Array(await crypto.subtle.digest('SHA-256', clientPublicBytes));
                const hashServer = new Uint8Array(await crypto.subtle.digest('SHA-256', ephemeralKeyBytes));
                scheme.salt = new Uint8Array(await crypto.subtle.digest('SHA-256', this.ConcatBuffers(hashClient, hashServer, initializationVector)));
                scheme.infoString += `|${GetURLBase64FromBytes(initializationVector)}`;
                break;
            }
            case 7: {
                scheme.salt = await this.HKDF(initializationVector, ephemeralKeyBytes, GetBytesFromUTF8('dilar.response.ecies.v7.salt'), 32);
                break;
            }
            case 8: {
                scheme.salt = new Uint8Array(await crypto.subtle.digest('SHA-256', this.ConcatBuffers(
                    this.LengthPrefixed(clientPublicBytes),
                    this.LengthPrefixed(ephemeralKeyBytes),
                    this.LengthPrefixed(initializationVector),
                )));
                scheme.infoString += `|${GetHexFromBytes(initializationVector)}`;
                break;
            }
            case 9: {
                scheme.salt = (await this.HMAC(initializationVector,
                    this.ConcatBuffers(
                        this.LengthPrefixed(ephemeralKeyBytes),
                        this.LengthPrefixed(clientPublicBytes),
                    ), 'SHA-512')).slice(0, 32);
                scheme.infoString += `|${GetHexFromBytes(new Uint8Array(await crypto.subtle.digest('SHA-256', initializationVector))).slice(0, 16)}`;
                break;
            }
            case 10: {
                scheme.salt = new Uint8Array(await crypto.subtle.digest('SHA-512', this.ConcatBuffers(
                    this.LengthPrefixed(clientPublicBytes),
                    this.LengthPrefixed(ephemeralKeyBytes),
                    this.LengthPrefixed(initializationVector),
                )));
                scheme.infoString += `|${GetHexFromBytes(new Uint8Array(await crypto.subtle.digest('SHA-512', initializationVector))).slice(0, 24)}`;
                scheme.hash = 'SHA-512';
                break;
            }
            case 11: {
                scheme.salt = await this.HMAC(ephemeralKeyBytes,
                    this.ConcatBuffers(
                        this.LengthPrefixed(initializationVector),
                        this.LengthPrefixed(clientPublicBytes),
                    ), 'SHA-512');
                scheme.infoString += `|${GetURLBase64FromBytes(new Uint8Array(await crypto.subtle.digest('SHA-384', initializationVector))).slice(0, 22)}`;
                scheme.hash = 'SHA-512';
                scheme.deriveNonce = true;
                break;
            }
            case 12: {

                scheme.salt = (await this.ClientKeyedSalt(ephemeralKeyBytes, initializationVector)).slice(0, 32);
                const infoMessage = new Uint8Array(await crypto.subtle.digest('SHA-256', this.ConcatBuffers(
                    this.LengthPrefixed(initializationVector),
                )));

                scheme.infoString += `|${GetURLBase64FromBytes(infoMessage).slice(0, 22)}`;
                scheme.hash = 'SHA-384';
                scheme.deriveNonce = true;
                scheme.aad = await this.AAD('dilar.response.ecies.v12', version, extraParameter, ephemeralKeyBytes, initializationVector, GetBytesFromURLBase64(cipherText).length);
                break;
            }
            case 13: {
                scheme.salt = await this.ClientKeyedSalt(ephemeralKeyBytes, initializationVector);
                scheme.infoString += `|${GetURLBase64FromBytes(new Uint8Array(await crypto.subtle.digest('SHA-512', this.ConcatBuffers(this.ToBigEndian16(initializationVector.length), initializationVector)))).slice(0, 22)}`;
                scheme.hash = 'SHA-512';
                scheme.deriveNonce = true;
                scheme.aad = await this.AAD('dilar.response.ecies.v13', version, extraParameter, ephemeralKeyBytes, initializationVector, GetBytesFromURLBase64(cipherText).length);
                scheme.cipher = 'chacha20poly1305';
                break;
            }
            case 14: {
                scheme.salt = await this.ServerKeyedSalt(ephemeralKeyBytes, initializationVector);
                scheme.infoString += `|${GetURLBase64FromBytes(new Uint8Array(await crypto.subtle.digest('SHA-512', this.ConcatBuffers(this.ToBigEndian16(initializationVector.length), initializationVector)))).slice(0, 22)}`;
                scheme.hash = 'SHA-512';
                scheme.deriveNonce = true;
                scheme.aad = await this.AAD('dilar.response.ecies.v14', version, extraParameter, ephemeralKeyBytes, initializationVector, GetBytesFromURLBase64(cipherText).length);
                scheme.cipher = 'gcmsiv';
                break;
            }
            case 15: {
                scheme.salt = await this.IvKeyedSalt(ephemeralKeyBytes, initializationVector);
                scheme.infoString += `|${GetURLBase64FromBytes(new Uint8Array(await crypto.subtle.digest('SHA-512', this.ConcatBuffers(this.ToBigEndian16(initializationVector.length), initializationVector, this.ToBigEndian16(ephemeralKeyBytes.length), ephemeralKeyBytes)))).slice(0, 22)}`;
                scheme.hash = 'SHA-512';
                scheme.deriveNonce = true;
                scheme.aad = await this.AAD('dilar.response.ecies.v15', version, extraParameter, ephemeralKeyBytes, initializationVector, GetBytesFromURLBase64(cipherText).length);
                scheme.cipher = 'aessiv';
                scheme.keyBytes = 64;
                break;
            }
            case 16: {
                scheme.salt = await this.HMAC(this.ConcatBuffers(clientPublicBytes, initializationVector), this.LengthPrefixed(ephemeralKeyBytes), 'SHA-384');
                scheme.infoString += `|${GetURLBase64FromBytes(new Uint8Array(await crypto.subtle.digest('SHA-384', this.ConcatBuffers(this.LengthPrefixed(initializationVector), this.LengthPrefixed(ephemeralKeyBytes))))).slice(0, 22)}`;
                scheme.hash = 'SHA-384';
                scheme.deriveNonce = true;
                scheme.nonceBytes = 24;
                scheme.aad = await this.AAD('dilar.response.ecies.v16', version, extraParameter, ephemeralKeyBytes, initializationVector, GetBytesFromURLBase64(cipherText).length);
                scheme.cipher = 'xchacha20poly1305';
                break;
            }
            case 17: {
                scheme.salt = await this.HMAC(this.ConcatBuffers(ephemeralKeyBytes, clientPublicBytes), this.LengthPrefixed(initializationVector));
                const infoHash = new Uint8Array(await crypto.subtle.digest('SHA-256', this.ConcatBuffers(
                    this.LengthPrefixed(GetBytesFromUTF8('dilar.response.ecies.v17')),
                    this.LengthPrefixed(GetBytesFromUTF8('17')),
                    this.LengthPrefixed(GetBytesFromUTF8(String(extraParameter))),
                    this.LengthPrefixed(ephemeralKeyBytes),
                    this.LengthPrefixed(initializationVector),
                )));
                scheme.infoString += `|${GetURLBase64FromBytes(infoHash)}`;
                scheme.deriveNonce = true;
                scheme.nonceBytes = 24;
                scheme.cipher = 'xsalsa20poly1305';
                break;
            }
            default: {
                throw new Error(`Unknown API decryption version : ${version} !`,);
            }
        }

        // 1. Import the shared secret as a base key for HKDF
        const baseKey = await crypto.subtle.importKey('raw', sharedSecretBits, { name: 'HKDF' }, false, ['deriveKey', 'deriveBits']);

        // 2. Derive bits using HKDF
        const keyLength = scheme.keyBytes;
        const lengthBytes = scheme.deriveNonce ? keyLength + scheme.nonceBytes : keyLength;
        const derivedBits = await crypto.subtle.deriveBits(
            {
                name: 'HKDF',
                hash: scheme.hash, // e.g., 'SHA-256'
                salt: scheme.salt,
                info: GetBytesFromUTF8(scheme.infoString)
            },
            baseKey,
            lengthBytes * 8 // length in bits
        );

        // 3. Extract key and nonce from the derived bits
        const keyBytes = derivedBits.slice(0, keyLength);
        const nonceBytes = scheme.deriveNonce
            ? derivedBits.slice(keyLength, keyLength + scheme.nonceBytes)
            : initializationVector;

        const ciphertextBytes = GetBytesFromURLBase64(cipherText);
        const tagBytes = GetBytesFromURLBase64(tag);
        if (scheme.cipher) {
            const key = new Uint8Array(keyBytes);
            const nonce = new Uint8Array(nonceBytes);
            const trailingTag = this.ConcatBuffers(ciphertextBytes, tagBytes);
            const leadingTag = this.ConcatBuffers(tagBytes, ciphertextBytes);
            let plaintext: Uint8Array;
            switch (scheme.cipher) {
                case 'chacha20poly1305':
                    plaintext = chacha20poly1305(key, nonce, scheme.aad).decrypt(trailingTag);
                    break;
                case 'gcmsiv':
                    plaintext = gcmsiv(key, nonce, scheme.aad).decrypt(trailingTag);
                    break;
                case 'aessiv':
                    plaintext = aessiv(key, scheme.aad, nonce).decrypt(leadingTag);
                    break;
                case 'xchacha20poly1305':
                    plaintext = xchacha20poly1305(key, nonce, scheme.aad).decrypt(trailingTag);
                    break;
                case 'xsalsa20poly1305':
                    plaintext = xsalsa20poly1305(key, nonce).decrypt(leadingTag);
                    break;
            }
            return <T>JSON.parse(GetUTF8FromBytes(new Uint8Array(plaintext)));
        }

        // 4. Import the derived key for AES-GCM (expects 32 bytes)
        const cryptoKey = await crypto.subtle.importKey(
            'raw',
            keyBytes,
            { name: 'AES-GCM' },
            false,
            ['decrypt']
        );

        // 5. Set up AES-GCM decryption parameters
        const decryptParams: AesGcmParams = {
            name: 'AES-GCM',
            iv: nonceBytes,
        };

        if (scheme.aad) {
            decryptParams.additionalData = scheme.aad;
        }

        const combinedCiphertextAndTag = this.ConcatBuffers(ciphertextBytes, tagBytes);
        const decryptedBuffer = await crypto.subtle.decrypt(
            decryptParams,
            cryptoKey,
            combinedCiphertextAndTag
        );
        return <T>JSON.parse(GetUTF8FromBytes(decryptedBuffer));
    }

    public async DecryptAssets(data: MediaEnvelope, passToken: string, mediaToken: string): Promise<APIPages> {
        if (data.v !== 1 || !passToken || !mediaToken) {
            throw new Error('Unsupported or invalid encrypted chapter assets');
        }
        const material = await crypto.subtle.importKey('raw', GetBytesFromUTF8(`${passToken}|${mediaToken}`), 'HKDF', false, ['deriveKey']);
        const key = await crypto.subtle.deriveKey({
            name: 'HKDF', hash: 'SHA-256', salt: GetBytesFromURLBase64(data.s),
            info: GetBytesFromUTF8(`dilar.media.payload.v1|${data.e}`)
        }, material, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
        const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: GetBytesFromURLBase64(data.iv) }, key,
            this.ConcatBuffers(GetBytesFromURLBase64(data.ct), GetBytesFromURLBase64(data.tag)));
        return JSON.parse(GetUTF8FromBytes(plaintext));
    }

    // --- Helper Utilities (No Node Buffer dependency) ---

    private ConcatBuffers(...arrays: Uint8Array[]): Uint8Array<ArrayBuffer> {
        const totalLength = arrays.reduce((sum, arr) => sum + arr.length, 0);
        const result = new Uint8Array(totalLength);
        let offset = 0;
        for (const arr of arrays) {
            result.set(arr, offset);
            offset += arr.length;
        }
        return result;
    }
}