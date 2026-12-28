import { cbc } from '@noble/ciphers/aes.js';
import { GetBase64FromBytes, GetBytesFromBase64, GetBytesFromUTF8, GetUTF8FromBytes } from '../BufferEncoder';
import { FetchJSON } from '../platform/FetchProvider';
import { LCG, RandomInt } from '../Random';
import * as Common from './decorators/Common';

type Screen = readonly [width: number, height: number];

/** Generates the M2 browser fingerprint and applies Bilibili's custom Base64 alphabet. */
export class M2 {
    private static readonly DESKTOP_SCREENS: readonly Screen[] = [
        [1920, 1080],
        [1536, 864],
        [1366, 768],
        [2560, 1440],
        [1440, 900],
        [1280, 720],
        [1680, 1050],
    ];
    private static readonly DESKTOP_MEMORY = ['4', '8', '8', '8'];
    private static readonly DESKTOP_CORES = ['4', '8', '8', '12', '16'];

    /**
     * Builds a desktop-style M2 fingerprint from browser details and randomized device properties.
     * @param userAgent - Browser user-agent string.
     * @param acceptLanguage - Browser's Accept-Language value, if available.
     * @param timeZone - Browser's resolved time-zone identifier.
     * @returns The serialized fingerprint JSON.
     */
    public static Fingerprint(userAgent: string, acceptLanguage: string | null, timeZone: string): string {
        const [width, height] = this.DESKTOP_SCREENS[RandomInt(this.DESKTOP_SCREENS.length - 1)];
        const browserBars = RandomInt(129, 80);
        const fields = [
            userAgent,
            this.Languages(acceptLanguage),
            `x${width}y${height}c24p24`,
            this.DESKTOP_MEMORY[RandomInt(this.DESKTOP_MEMORY.length - 1)],
            this.DESKTOP_CORES[RandomInt(this.DESKTOP_CORES.length - 1)],
            'Google Inc.',
            'Win32',
            '#',
            '#',
            timeZone,
            (RandomInt(99) < 20).toString(),
            'false',
            '#',
            `${width}x${height - browserBars}`,
            'false',
            '#',
            '#',
            '2',
            '0',
            '0',
            '0',
        ];
        return JSON.stringify({
            bilibili_0: 1,
            bilibili_16: 'Error|at g|at encodeM2Sync|at Object.generate',
            bilibili_17: fields.join('|'),
            bilibili_18: 'C.de.1|C.ga.1|C.pa.1|C.ca.1|H.cm.1|H.tb.1|H.tL.1|H.tn.1|H.gt.1|O.tp.1|O.tb.1|O.cm.1|O.gt.1|O.de.1|O.ga.1|O.pa.1|O.ca.1|W.rs.1|W.gr.1|W.gn.1|W2.rs.1|W2.gr.1|W2.gn.1|U.cL.1|U.rL.1|w.Bb.1|H.ss.1|H.sg.1',
            bilibili_19: 'r|v',
        });
    }

    /** Replaces standard Base64 symbols with the alphabet expected by Bilibili's M2 field. */
    public static FromBase64(base64: string): string {
        return Array.from(base64, character => {
            const index = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/='.indexOf(character);
            return character === '=' ? 'z' : 'ZBCDe0WGH1IJ9Kl3MNo2PQRstuVF+/=XY5Aab4cdEfghij6kLmnOpq7rSTU8vwxyz'[index];
        }).join('');
    }

    private static Languages(acceptLanguage: string | null): string {
        const languages = acceptLanguage
            ?.split(',')
            .map(language => language.split(';', 1)[0].trim())
            .filter(language => language.length > 0)
            .join(',');
        return languages || 'en-US,en';
    }
}

/** Creates the request signature required by Bilibili's signed Twirp methods. */
export class UltraSign {
    private static readonly SIGNED_QUERY = 'a810devicepcnov27platformweb';
    private static readonly RC4_KEY = [1, 3, 7];
    private static readonly ALPHABET_EVEN_TS = 'UalVqQk8T7+5oJxC6MzIniWDrc3XERGN/wdLyp90mf2tHuvsgeSjZbBF1KAOPhY4';
    private static readonly ALPHABET_ODD_TS = 'zI3XZb8T7+5opF1KJxUaBqQk90mf6MlVCEceSjAOPhY42RGN/wdLytHuvsgniWDr';
    private static readonly HASH_ALPHABET = Array.from('0123456789abcdef', character => 'br5NH9CxpvJzmEt3OqoF7jgWMIZ2UnASfc8K6XaLYylT1eVBGh4sdQkDwRP0ui'[character.charCodeAt(0) % 62]).join('');
    private static readonly TS_POSITIONS = [41, 37, 23, 29, 13, 19, 5, 47, 7, 11, 17];

    /**
     * Signs a serialized request body for the supplied Unix-millisecond timestamp.
     * @param body - Exact JSON body sent in the Twirp request.
     * @param timestamp - Timestamp in milliseconds; use bigint when exact integer precision is needed.
     * @returns The 48-character `ultra_sign` value.
     */
    public static Sign(body: string, timestamp: number | bigint): string {
        const ts = typeof timestamp === 'bigint' ? timestamp : this.ToTimestamp(timestamp);
        const queryHash = this.Hash(`${this.SIGNED_QUERY}${ts.toString(16)}`);
        const bodyHash = this.Hash(`${body}${(ts >> 7n).toString(2)}`);
        const bodyBytes = GetBytesFromUTF8(body);
        const alphabet = ts % 2n === 0n ? this.ALPHABET_EVEN_TS : this.ALPHABET_ODD_TS;
        const maskedBodyHash = this.Hash(this.MaskBody(bodyBytes, alphabet));
        const seed = this.Seed(ts, queryHash, bodyHash, maskedBodyHash);
        const firstHash = this.Hash(this.Concat(seed, queryHash.charCodeAt(7), bodyHash.charCodeAt(29)));
        const secondHash = this.Hash(this.Concat(seed, maskedBodyHash.charCodeAt(31)));
        const sign = (firstHash.slice(0, 24) + secondHash.slice(0, 24)).split('');
        const timestampHex = ts.toString(16).padStart(this.TS_POSITIONS.length, '0');
        this.TS_POSITIONS.forEach((position, index) => sign[position] = timestampHex[index]);
        return sign.join('');
    }

    private static ToTimestamp(timestamp: number): bigint {
        if (!Number.isSafeInteger(timestamp)) throw new RangeError('Timestamp must be a safe integer.');
        return BigInt(timestamp);
    }

    /** Combines timestamp bytes and selected hash bytes into the signing algorithm's fixed seed. */
    private static Seed(timestamp: bigint, queryHash: string, bodyHash: string, maskedBodyHash: string): Uint8Array<ArrayBuffer> {
        const timestampByte = (shift: bigint) => Number(BigInt.asUintN(8, timestamp >> shift));
        return Uint8Array.from([
            1, timestampByte(23n), 0, 0, 0, 2, this.ByteAt(bodyHash, 11), 0, 0, 5, 0, 0, timestampByte(24n), 7,
            timestampByte(15n), 7, 2, this.ByteAt(maskedBodyHash, 19), this.ByteAt(queryHash, 23), timestampByte(8n),
            1, 1, 0, 6, 5, 0, 4, this.ByteAt(bodyHash, 7), timestampByte(31n),
        ]);
    }

    private static ByteAt(hash: string, index: number): number {
        return hash.charCodeAt(index) & 0xFF;
    }

    /** Applies Bilibili's custom 128-bit hash to text or raw bytes. */
    private static Hash(input: string | Uint8Array): string {
        const bytes = typeof input === 'string' ? GetBytesFromUTF8(input) : input;
        let a = 0xDEADBEEF | 0;
        let b = 0x12345678;
        let c = 0xABCDEF01 | 0;
        let d = 0xFEEDCAFE | 0;
        const padded = this.Pad(bytes);
        for (let offset = 0; offset < padded.length; offset += 4) {
            const messageWord = padded[offset]
                | padded[offset + 1] << 8
                | padded[offset + 2] << 16
                | padded[offset + 3] << 24
                | 0;
            const firstMix = this.Choose(b, a, d) + c + messageWord | 0;
            const secondMix = messageWord + b + (firstMix ^ a ^ d) | 0;
            const thirdMix = a + messageWord + this.Choose(secondMix, firstMix, d) | 0;
            d = this.RotateLeft(messageWord + d + (secondMix ^ firstMix ^ thirdMix) | 0, 11);
            a = this.RotateLeft(thirdMix, 3);
            c = this.RotateLeft(firstMix, 5);
            b = this.RotateLeft(secondMix, 7);
        }
        return [c, b, a, d].map(word => {
            let result = '';
            for (let shift = 28; shift >= 0; shift -= 4) result += this.HASH_ALPHABET[word >>> shift & 15];
            return result;
        }).join('');
    }

    private static Choose(selector: number, x: number, y: number): number {
        return selector & x | ~selector & y;
    }

    private static Pad(input: Uint8Array): Uint8Array<ArrayBuffer> {
        const padded = new Uint8Array(Math.floor((input.length + 9) / 64 + 1) * 64);
        padded.set(input);
        padded[input.length] = 0x80;
        let bitLength = BigInt(input.length) * 8n;
        for (let i = 0; i < 8; i++) {
            padded[padded.length - 8 + i] = Number(bitLength & 0xFFn);
            bitLength >>= 8n;
        }
        return padded;
    }

    private static RotateLeft(value: number, shift: number): number {
        return value << shift | value >>> 32 - shift | 0;
    }

    /** RC4-masks the body bytes and encodes them using the timestamp-specific alphabet. */
    private static MaskBody(body: Uint8Array, alphabet: string): string {
        const padding = (3 - body.length % 3) % 3;
        const stream = this.Keystream(body.length);
        const bytes = new Uint8Array(body.length + padding);
        for (let i = 0; i < body.length; i++) bytes[i] = body[i] ^ stream[i];
        let encoded = '';
        for (let i = 0; i < bytes.length; i += 3) {
            const group = bytes[i] << 16 | bytes[i + 1] << 8 | bytes[i + 2];
            for (let shift = 18; shift >= 0; shift -= 6) encoded += alphabet[group >>> shift & 63];
        }
        return encoded + '='.repeat(padding);
    }

    /** Generates the modified RC4 keystream used only for the UltraSign body mask. */
    private static Keystream(length: number): Uint8Array<ArrayBuffer> {
        const state = Array.from({ length: 256 }, (_, index) => index);
        let j = 0;
        for (let i = 0; i < 256; i++) {
            j = j + this.RC4_KEY[i % this.RC4_KEY.length] + state[i] & 255;
            const swapped = state[j];
            state[j] = state[i];
            state[i] = swapped ^ i;
        }
        let i = 0;
        j = 0;
        return Uint8Array.from({ length }, () => {
            i = i + 1 & 255;
            j = j + state[i] & 255;
            const swapped = state[i];
            state[i] = state[j];
            state[j] = swapped;
            return state[state[i] + state[j] + 1 & 255];
        });
    }

    private static Concat(seed: Uint8Array, ...bytes: number[]): Uint8Array<ArrayBuffer> {
        return Uint8Array.from([...seed, ...bytes]);
    }
}

type APIResponse<T> = {
    code: number;
    msg?: string;
    data?: T;
    bytesData?: string;
};

type BuvidData = {
    b_3: string;
    b_4: string;
};

/** Decrypts AES-192-CBC encrypted Twirp `bytesData` responses. */
class ResponseDecryptor {
    /** Derives the response key from buvid3 and the request ID, then decrypts the UTF-8 JSON. */
    public static Decrypt(data: Uint8Array<ArrayBuffer>, buvid3: string, idField: string): string {
        const buvid = GetBytesFromUTF8(buvid3).filter((_byte, index) => index % 2 === 0).slice(0, 18);
        const id = GetBytesFromUTF8(idField).slice(-3);
        const key = new Uint8Array(24).fill('='.charCodeAt(0));
        const prefix = GetBytesFromUTF8('web');
        key.set(buvid);
        key.set(prefix, buvid.length);
        key.set(id, buvid.length + prefix.length);
        // AES-192-CBC is not suported by Chrome, so we use a third-party library to decrypt the response.
        const plaintext = cbc(key, key.slice(0, 16)).decrypt(data);
        return GetUTF8FromBytes(plaintext);
    }
}

/** Handles Bilibili Twirp requests and the key material used to decrypt protected images. */
export class DRMProvider {
    readonly #baseURI: URL;
    #buvidData?: Promise<BuvidData>;
    #keyPair?: Promise<CryptoKeyPair>;

    public constructor(baseURI: URL) {
        this.#baseURI = baseURI;
    }

    /** Returns the base64-encoded P-256 public key to include as ImageToken's `m1`. */
    public async GetPublicKey(): Promise<string> {
        const { publicKey } = await this.GetKeyPair();
        const exportedKey = await crypto.subtle.exportKey('raw', publicKey);
        return GetBase64FromBytes(new Uint8Array(exportedKey));
    }

    /**
     * Decrypts downloaded image bytes using the cipher parameters in the tokenized URL.
     * @param encrypted - Downloaded image response bytes.
     * @param cpx - Cipher parameters from the tokenized image URL.
     * @param timestamp - Hex-encoded URL timestamp used to seed marker placement.
     * @returns Decrypted image bytes.
     */
    public async DecryptImage(encrypted: ArrayBuffer, cpx: string, timestamp: string): Promise<Blob> {
        const timestampValue = BigInt(timestamp.startsWith('0x') ? timestamp : `0x${timestamp}`);
        const { privateKey } = await this.GetKeyPair();
        const decrypted = await ImageCipher.Decrypt(new Uint8Array(encrypted), GetBytesFromBase64(cpx), timestampValue, privateKey);
        return Common.GetTypedData(decrypted.buffer);
    }

    /**
     * Sends a Twirp request, adding M2/signature metadata and decrypting `bytesData` when returned.
     * @param uri - Page URL used as the request referrer.
     * @param method - Twirp method name.
     * @param payload - JSON request body before optional M2 metadata is added.
     * @param payloadWithFingerprint - Whether to add an M2 fingerprint to the body.
     * @returns The response's `data` value, either directly or after decryption.
     */
    public async FetchTwirp<T extends JSONElement>(uri: URL, method: string, payload: JSONObject, payloadWithFingerprint = true): Promise<T> {
        const { b_3: buvid3, b_4: buvid4 } = await this.GetBuvid();
        const idField = this.GetIdField(method, payload);
        const bodyPayload = { ...payload };
        if (payloadWithFingerprint) {
            const acceptLanguage = navigator.languages?.join(',') || navigator.language;
            const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
            const fingerprint = M2.Fingerprint(navigator.userAgent, acceptLanguage, timeZone);
            const encodedFingerprint = GetBase64FromBytes(GetBytesFromUTF8(fingerprint));
            bodyPayload.m2 = M2.FromBase64(encodedFingerprint);
        }

        const body = JSON.stringify(bodyPayload);
        const endpoint = new URL(`/twirp/comic.v1.Comic/${method}`, this.#baseURI);
        endpoint.searchParams.set('device', 'pc');
        endpoint.searchParams.set('platform', 'web');
        if (idField !== undefined) endpoint.searchParams.set('ultra_sign', UltraSign.Sign(body, Date.now()));
        endpoint.searchParams.set('nov', '27');
        endpoint.searchParams.set('a', '810');

        const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            Cookie: `buvid3=${buvid3}; buvid4=${buvid4}`,
            Referer: uri.href,
        };
        if (idField !== undefined) headers['x-bili-data-sn'] = '1E74C20E5720FBF3BB351965D7A9DFC1';
        const { bytesData, data } = await FetchJSON<APIResponse<T>>(new Request(endpoint, {
            method: 'POST',
            headers,
            body,
        }));
        if (bytesData !== undefined) {
            const encoded = bytesData.replace(/\s/g, '');
            const bytes = GetBytesFromBase64(encoded + '='.repeat((4 - encoded.length % 4) % 4));
            return <T>JSON.parse(await ResponseDecryptor.Decrypt(bytes, buvid3, idField));
        }
        return data;
    }

    private GetKeyPair(): Promise<CryptoKeyPair> {
        if (this.#keyPair === undefined) {
            this.#keyPair = crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']).catch(error => {
                this.#keyPair = undefined;
                throw error;
            });
        }
        return this.#keyPair;
    }

    private GetBuvid(): Promise<BuvidData> {
        if (this.#buvidData === undefined) {
            this.#buvidData = FetchJSON<APIResponse<BuvidData>>(new Request('https://api.bilibili.com/x/frontend/finger/spi', {
                headers: { Referer: this.#baseURI.href },
            })).then(response => {
                if (response.code !== 0 || response.data === undefined) {
                    throw new Error(response.msg || `Unable to retrieve Bilibili buvid (${response.code}).`);
                }
                return response.data;
            }).catch(error => {
                this.#buvidData = undefined;
                throw error;
            });
        }
        return this.#buvidData;
    }

    private GetIdField(method: string, payload: JSONObject): string | undefined {
        switch (method) {
            case 'ClassPage': return `${payload.style_id}`;
            case 'ComicDetail': return `${payload.comic_id}`;
            case 'GetImageIndex': return `${payload.ep_id}`;
            case 'ImageToken': return typeof payload.urls === 'string' ? payload.urls : JSON.stringify(payload.urls);
            default: return undefined;
        }
    }
}

/** Reconstructs and decrypts Bilibili's marker-interleaved protected image format. */
export class ImageCipher {
    private static readonly MARKER_COUNT = 69;
    private static readonly SERVER_KEY_MARKER = 4;
    private static readonly SERVER_KEY_SIZE = 65;
    private static readonly MODES = new Map<number, { algorithm: 'AES-CTR' | 'AES-CBC', ivOffset: number, encryptedLength: number }>([
        [3, { algorithm: 'AES-CTR', ivOffset: 25, encryptedLength: 25600 }],
        [6, { algorithm: 'AES-CBC', ivOffset: 33, encryptedLength: 21520 }],
        [7, { algorithm: 'AES-CTR', ivOffset: 25, encryptedLength: 25600 }],
        [8, { algorithm: 'AES-CTR', ivOffset: 31, encryptedLength: 25600 }],
    ]);

    /**
     * Removes marker bytes and decrypts the image's encrypted head using an ECDH-derived AES key.
     * @param encrypted - Image response bytes, including the mode byte and inserted markers.
     * @param cpx - Cipher parameters from the tokenized image URL.
     * @param timestamp - Hex-decoded URL timestamp used to seed marker placement.
     * @param privateKey - Reader's P-256 private key corresponding to the public key sent as `m1`.
     * @returns Reconstructed image bytes.
     */
    public static async Decrypt(encrypted: Uint8Array, cpx: Uint8Array, timestamp: number | bigint, privateKey: CryptoKey): Promise<Uint8Array<ArrayBuffer>> {
        const imageLength = encrypted.length - 1 - this.MARKER_COUNT;
        const mode = this.MODES.get(encrypted[0]);
        const { algorithm: cipherMode, encryptedLength: maxEncryptedLength, ivOffset } = mode;
        const iv = cpx.slice(ivOffset, ivOffset + 16);
        const timestampValue = typeof timestamp === 'bigint' ? timestamp : this.ToTimestamp(timestamp);
        const markerSeed = timestampValue - BigInt(imageLength) - BigInt(this.MARKER_COUNT);
        const markers = this.MarkerPositions(imageLength, markerSeed);
        const serverKey = Uint8Array.from({ length: this.SERVER_KEY_SIZE }, (_, index) => {
            const marker = markers[this.SERVER_KEY_MARKER + index];
            return encrypted[1 + marker];
        });

        // Rebuild the original image by copying each span around the inserted marker bytes.
        const image = new Uint8Array(imageLength);
        let sourcePosition = 0;
        let targetPosition = 0;
        for (const marker of markers) {
            const length = marker - sourcePosition;
            image.set(encrypted.subarray(1 + sourcePosition, 1 + marker), targetPosition);
            sourcePosition = marker + 1;
            targetPosition += length;
        }
        image.set(encrypted.subarray(1 + sourcePosition, 1 + sourcePosition + imageLength - targetPosition), targetPosition);

        const serverPublicKey = await crypto.subtle.importKey('raw', serverKey, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
        const sharedSecret = await crypto.subtle.deriveBits({ name: 'ECDH', public: serverPublicKey }, privateKey, 256);
        const aesKey = await crypto.subtle.importKey('raw', sharedSecret, cipherMode, false, ['decrypt']);
        const encryptedLength = Math.min(maxEncryptedLength, imageLength);
        const encryptedHead = image.subarray(0, encryptedLength);
        const algorithm: AesCtrParams | AesCbcParams = cipherMode === 'AES-CTR'
            ? { name: 'AES-CTR', counter: iv, length: 128 }
            : { name: 'AES-CBC', iv };
        const plainHead = new Uint8Array(await crypto.subtle.decrypt(algorithm, aesKey, encryptedHead));
        const result = new Uint8Array(plainHead.length + imageLength - encryptedLength);
        result.set(plainHead);
        result.set(image.subarray(encryptedLength), plainHead.length);
        return result;
    }

    private static ToTimestamp(timestamp: number): bigint {
        if (!Number.isSafeInteger(timestamp)) throw new RangeError('Timestamp must be a safe integer.');
        return BigInt(timestamp);
    }

    /** Reproduces the server's sorted marker positions using its 32-bit LCG seed. */
    private static MarkerPositions(range: number, seed: bigint): number[] {
        const random = LCG(Number(seed & 0xFFFFFFFFn), 1664525, 1013904223, 2 ** 32);
        const positions = new Set<number>();
        while (positions.size < this.MARKER_COUNT) {
            positions.add(Math.floor(random.next().value / 4294967296 * range));
        }
        return Array.from(positions).sort((self, other) => self - other);
    }
}
