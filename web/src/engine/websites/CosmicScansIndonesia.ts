import { Tags } from '../Tags';
import icon from './CosmicScansIndonesia.webp';
import { XOR } from '../Crypto';
import { GetBytesFromHex, GetBytesFromURLBase64, GetBytesFromUTF8, GetHexFromBytes, GetURLBase64FromBytes, GetUTF8FromBytes } from '../BufferEncoder';
import { AddAntiScrapingDetection, FetchRedirection } from '../platform/AntiScrapingDetection';
import { FetchJSON, FetchWindowScript } from '../platform/FetchProvider';
import { FisherYates } from '../Random';
import { Chapter, DecoratableMangaScraper, Manga, type MangaPlugin, Page } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';

type APIResult<T> = {
    data: T;
};

type APIManga = APIResult<{
    slug: string;
    title: string;
}>;

type APIMangas = APIResult<APIManga['data'][]> & {
    cursor: {
        nextCursor: string;
    };
};

type APIChapters = APIResult<{
    chapters: {
        slug: string;
        chapterNum: string;
    }[];
}>;

type APIPages = APIResult<{
    pageCount: number;
}>;

type APISession = APIResult<{
    sessionId: string;
    axisKeys?: string[];
    sealed?: {
        ct: string;
        iv: string;
        pub: string;
    };
    v?: number;
    pass?: string;
}>;

type GeneratedKeys = {
    pub: string;
    privateKey: CryptoKey;
    dev: string;
    signKey: CryptoKey;
};

type UnsealedSession = {
    axisKeys: string[];
    pageCount: number | null;
    recipe?: string;
};

const cfTurnstileTokenName = crypto.randomUUID();
const APIURL = 'https://cdncid.csmcscns.id/v1/';

// TODO: Simplify ... e.g., split into 2 different detections per path
AddAntiScrapingDetection(async invoke => invoke(`
    new Promise(async (resolve, reject) => {
        try {

            const isMainPage = window.location.pathname === '/';
            document.head.innerHTML = '';

            const cfToken = window.localStorage.getItem('${cfTurnstileTokenName}');
            if (cfToken) {
                if (isMainPage) window.localStorage.removeItem('${cfTurnstileTokenName}');
                return resolve(${FetchRedirection.None});
            }

            // On chapter pages without a token, check whether protection is enabled before showing Turnstile.
            if (!isMainPage) {
                const response = await fetch('${APIURL}manga/img/config');
                const { data } = await response.json();
                if (data && data.protectionEnabled === false) {
                    return resolve(${FetchRedirection.None});
                }
            }

            document.body.innerHTML = '<div id="cf-turnstile" style="display: grid; height: 100vh; place-items: center;"></div>';
            const script = document.createElement('script');
            script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
            script.onerror = reject;
            script.onload = () => window.turnstile.render('#cf-turnstile', {
                'sitekey': '0x4AAAAAAFrnsF7VWVgNrK9k',
                cData: isMainPage ? 'browser-verification' : undefined,
                'callback': async (token) => {
                    try {
                        window.localStorage.setItem('${cfTurnstileTokenName}', token);
                        if (isMainPage) {
                            await fetch('/api/verify', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ token })
                            });
                        }
                        resolve(${FetchRedirection.Automatic});
                        setTimeout(() => window.location.reload(), 750);
                    } catch (error) {
                        reject(error);
                    }
                },
                'before-interactive-callback': () => resolve(${FetchRedirection.Interactive}),
            });
            document.head.appendChild(script);

        } catch (error) {
            reject(error);
        }

    });
`), /^https:\/\/\d+\.cosmicscans\.to/);

@Common.ImageAjax(true)
export default class extends DecoratableMangaScraper {

    public constructor() {
        super('cosmicscansid', 'Cosmic Scans Indonesia', 'https://04.cosmicscans.to', Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Language.Indonesian, Tags.Source.Scanlator);
    }

    public override get Icon() {
        return icon;
    }

    public override async Initialize(): Promise<void> {
        this.URI.href = await FetchWindowScript(new Request(this.URI), 'window.location.origin');
        console.log(`Assigned URL '${this.URI}' to ${this.Title}`);
    }

    public override ValidateMangaURL(url: string): boolean {
        return new RegExpSafe('^https://\\d+.cosmicscans.to/series/[^/]+/$').test(url);
    }

    public override async FetchManga(provider: MangaPlugin, url: string): Promise<Manga> {
        const { data: { title, slug } } = await FetchJSON<APIManga>(new Request(new URL(`./manga/mangaDetail/${url.split('/').filter(Boolean).at(-1)}`, APIURL)));
        return new Manga(this, provider, slug, title);
    }

    public override async FetchMangas(provider: MangaPlugin): Promise<Manga[]> {
        type This = typeof this;
        return Array.fromAsync(async function* (this: This) {
            let cursor: string;
            for (let run = true; run;) {
                const { data, cursor: { nextCursor } } = await FetchJSON<APIMangas>(new Request(new URL(`./manga/allComics?limit=100&after=${cursor}`, APIURL)));
                const mangas = data.map(({ slug, title }) => new Manga(this, provider, `${slug}`, title));
                nextCursor ? cursor = nextCursor : run = false;
                yield* mangas;
            }
        }.call(this));
    }

    public override async FetchChapters(manga: Manga): Promise<Chapter[]> {
        const { data: { chapters } } = await FetchJSON<APIChapters>(new Request(new URL(`./manga/mangaDetail/${manga.Identifier}`, APIURL)));
        return chapters.map(({ slug, chapterNum }) => new Chapter(this, manga, slug, `Chapter ${chapterNum}`));
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]> {
        const chapterUrl = new URL(`/chapter/${chapter.Identifier}`, this.URI);
        const { token, pass } = await FetchWindowScript<{ token: string | null; pass: string | null }>(new Request(chapterUrl), `({ token: window.localStorage.getItem('${cfTurnstileTokenName}'), pass: window.localStorage.getItem('cosmic_img_pass') })`);

        const { dev, pub, privateKey, signKey } = await this.#GenerateKeys();
        const { data: { sessionId, axisKeys, sealed, v, pass: sessionPass } } = await FetchJSON<APISession>(new Request(new URL(`./manga/img/session`, APIURL), {
            method: 'POST',
            headers: {
                Origin: this.URI.origin,
                Referer: this.URI.href,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                chapter_slug: chapter.Identifier,
                ...pass ? { pass } : { turnstile_token: token ?? 'dev-bypass' },
                dev,
                pub,
            }),
        }));

        if (sessionPass) {
            await FetchWindowScript<void>(new Request(chapterUrl), `window.localStorage.setItem('cosmic_img_pass', ${JSON.stringify(sessionPass)})`);
        }

        let resolvedAxisKeys = axisKeys;
        let pageCount: number | null = null;
        let recipe: string | undefined;

        // In case the session is sealed, unseal it to get the axis keys and page count.
        if (sealed) {
            ({ axisKeys: resolvedAxisKeys, pageCount, recipe } = await this.#UnsealSession(sessionId, sealed, privateKey));
        }
        if (!resolvedAxisKeys) throw new Error('Cosmic Scans session response did not include keys');

        if (pageCount === null) {
            const { data } = await FetchJSON<APIPages>(new Request(new URL(`./manga/readingPage/${chapter.Identifier}`, APIURL)));
            pageCount = data.pageCount;
        }

        const [signatureKeyData, contentKey] = resolvedAxisKeys.map(GetBytesFromHex);
        const version = v ?? 1;

        // compute fake images (trap) indexes
        const traps = version >= 2 ? await this.#GetTrapIndexes(signatureKeyData, pageCount) : [];

        // compute shuffled indexes (to restore page order)
        const shuffledIndexes = version >= 3 ? await this.#GetShuffledIndexes(signatureKeyData, pageCount) : undefined;
        const inverseShuffle = shuffledIndexes && new Array<number>(pageCount);
        shuffledIndexes?.forEach((pageIndex, index) => inverseShuffle[pageIndex] = index);

        const createPage = async (index: number): Promise<Page> => {
            let pageIndex = inverseShuffle ? inverseShuffle[index] : index;
            for (const trap of traps) if (trap <= pageIndex) pageIndex++;
            const securePageID = await this.#GeneratePageSecureID(sessionId, chapter.Identifier, pageIndex, contentKey, signatureKeyData, version >= 3 ? signKey : undefined, recipe, chapterUrl);
            return new Page(this, chapter, new URL(`./manga/img/r/${securePageID}`, APIURL), { Referer: this.URI.href });
        };

        // If present, execute the API-provided recipe in the chapter page through FetchWindowScript.
        // Process pages sequentially to avoid opening multiple browser windows at once.
        if (recipe) {
            const pages: Page[] = [];
            for (let index = 0; index < pageCount; index++) pages.push(await createPage(index));
            return pages;
        }

        //default: parallelize page creation for speed, since no recipe code needs to be executed
        return await Promise.all(Array.from({ length: pageCount }, (_, index) => createPage(index)));
    }

    /** Generates ephemeral ECDH and ECDSA keys for an image session.
     * @returns The exported public keys and private keys used to open and sign the session.
     */
    async #GenerateKeys(): Promise<GeneratedKeys> {
        const [ecdhKey, ecdsaKey] = await Promise.all([
            crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']),
            crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']),
        ]);
        const [ecdhPubBytes, ecdsaPubBytes] = await Promise.all([
            crypto.subtle.exportKey('raw', ecdhKey.publicKey),
            crypto.subtle.exportKey('spki', ecdsaKey.publicKey),
        ]);
        return {
            pub: GetURLBase64FromBytes(new Uint8Array(ecdhPubBytes)),
            privateKey: ecdhKey.privateKey,
            dev: GetURLBase64FromBytes(new Uint8Array(ecdsaPubBytes)),
            signKey: ecdsaKey.privateKey,
        };
    }

    /** Opens the server-sealed session keys and optional page metadata.
     * @param sessionId - The session identifier used as HKDF salt and AES-GCM additional data.
     * @param sealed - The server's encrypted session payload.
     * @param privateKey - The client ECDH private key corresponding to the submitted public key.
     * @returns The axis keys, optional page count, and optional signing recipe.
     */
    async #UnsealSession(sessionId: string, sealed: NonNullable<APISession['data']['sealed']>, privateKey: CryptoKey): Promise<UnsealedSession> {
        const sealedPublicKey = await crypto.subtle.importKey('raw', GetBytesFromURLBase64(sealed.pub), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
        const sharedSecret = await crypto.subtle.deriveBits({ name: 'ECDH', public: sealedPublicKey }, privateKey, 256);
        const hkdfKey = await crypto.subtle.importKey('raw', sharedSecret, 'HKDF', false, ['deriveKey']);
        const decryptionKey = await crypto.subtle.deriveKey({
            name: 'HKDF',
            hash: 'SHA-256',
            salt: GetBytesFromUTF8(sessionId),
            info: GetBytesFromUTF8('cosmic-img-axis'),
        }, hkdfKey, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
        const openedKeys = new Uint8Array(await crypto.subtle.decrypt({
            name: 'AES-GCM',
            iv: GetBytesFromURLBase64(sealed.iv),
            additionalData: GetBytesFromUTF8(sessionId),
        }, decryptionKey, GetBytesFromURLBase64(sealed.ct)));

        return {
            axisKeys: [
                GetHexFromBytes(openedKeys.subarray(0, 32)),
                GetHexFromBytes(openedKeys.subarray(32, 64)),
            ],
            pageCount: openedKeys.length >= 66 ? openedKeys[64] << 8 | openedKeys[65] : null,
            recipe: openedKeys.length > 66 ? GetUTF8FromBytes(openedKeys.subarray(66)) : undefined,
        };
    }

    /** Derives the decoy-page indexes from the session's HMAC key.
     * @param keyData - The first axis key used to generate deterministic HMAC values.
     * @param pageCount - The number of real pages in the chapter.
     * @returns Sorted trap indexes that must be skipped when forming image URLs.
     */
    async #GetTrapIndexes(keyData: Uint8Array<ArrayBuffer>, pageCount: number): Promise<number[]> {
        if (pageCount < 3) return [];
        const key = await crypto.subtle.importKey('raw', keyData, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
        const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, GetBytesFromUTF8('trap')));
        const trapCount = 1 + signature[0] % 2;
        const traps = new Set<number>();
        for (let index = 0; index < trapCount; index++) {
            const trap = 1 + (signature[1 + 2 * index] << 8 | signature[2 + 2 * index]) % (pageCount - 1);
            traps.add(trap);
        }
        return [...traps].sort((self, other) => self - other);
    }

    /** Recreates the server's deterministic Fisher-Yates page permutation.
     * @param keyData - The first axis key used to derive shuffle bytes.
     * @param pageCount - The number of real pages to permute.
     * @returns The shuffled page indexes.
     */
    async #GetShuffledIndexes(keyData: Uint8Array<ArrayBuffer>, pageCount: number): Promise<number[]> {
        const key = await crypto.subtle.importKey('raw', keyData, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
        const randomBytes: number[] = [];
        for (let counter = 0; randomBytes.length < 2 * pageCount; counter++) {
            const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, GetBytesFromUTF8(`shuf|${counter}`)));
            randomBytes.push(...signature);
        }
        const swapIndexes = (function* () {
            for (let index = pageCount - 1; index > 0; index--) {
                yield randomBytes[2 * index] << 8 | randomBytes[2 * index + 1];
            }
        })();
        return FisherYates.WithModuloDerivation(swapIndexes).Shuffle(...Array.from({ length: pageCount }, (_, index) => index));
    }

    /** Encrypts a chapter page identifier and builds its signed image URL component.
     * @param sessionId - The image session identifier.
     * @param chapterSlug - The chapter slug included in the page identifier.
     * @param pageIndex - The server-side page index, adjusted for shuffle and traps.
     * @param contentKey - The second axis key used to XOR the page identifier.
     * @param signatureKeyData - The first axis key used for the HMAC signature.
     * @param signKey - The optional ECDSA private key required by session version 3 and later.
     * @param recipe - An optional server-provided transform applied before HMAC signing.
     * @param chapterUrl - The chapter URL used to execute the transform in its page context.
     * @returns The encoded, signed image identifier.
     */
    async #GeneratePageSecureID(sessionId: string, chapterSlug: string, pageIndex: number, contentKey: Uint8Array<ArrayBuffer>, signatureKeyData: Uint8Array<ArrayBuffer>, signKey: CryptoKey | undefined, recipe: string | undefined, chapterUrl: URL): Promise<string> {
        const data = XOR(GetBytesFromUTF8(`${chapterSlug}:${pageIndex}:${Date.now()}`), contentKey);
        let signedData = data;
        if (recipe) {
            const transformed = await FetchWindowScript<number[]>(new Request(chapterUrl), `(() => { const transform = Function(${JSON.stringify(recipe)})(); const data = new Uint8Array(${JSON.stringify(Array.from(data))}); return Array.from(transform(data)); })()`);
            signedData = Uint8Array.from(transformed);
        }
        const key = await crypto.subtle.importKey('raw', signatureKeyData, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
        const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, signedData));
        let securePageID = `${sessionId}.${GetURLBase64FromBytes(signature)}.${GetURLBase64FromBytes(data)}`;
        if (signKey) {
            const ecdsaSignature = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signKey, data));
            securePageID += `.${GetURLBase64FromBytes(ecdsaSignature)}`;
        }
        return securePageID;
    }
}