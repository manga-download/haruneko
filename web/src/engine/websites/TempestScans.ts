import { Tags } from '../Tags';
import icon from './TempestScans.webp';
import { FetchJSON, FetchWindowPreloadScript, FetchWindowScript } from '../platform/FetchProvider';
import { Chapter, DecoratableMangaScraper, Manga, type MangaPlugin, Page } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import { GetBase64FromBytes, GetBytesFromBase64, GetBytesFromUTF8 } from '../BufferEncoder';
import { AddAntiScrapingDetection, FetchRedirection } from '../platform/AntiScrapingDetection';
import { DecryptAES } from '../Crypto';
import type { Priority } from '../taskpool/DeferredTask';

type APIManga = {
    slug: string;
    title: string;
};

type APIMangas = {
    items: APIManga[];
    nextCursor: string;
};

type APIChapter = {
    id: number;
    number: number;
    pages?: {
        url: string;
    }[];
    encrypted?: boolean;
};

type APIChapterKey = {
    serverPublicKey: string;
    iv: string;
    wrappedKey: string;
    pass: string;
    readerPass: string;
};

type PageKey = {
    key: string;
};

const cfTurnstileTokenName = crypto.randomUUID();
const chapterIdTokenName = crypto.randomUUID();

AddAntiScrapingDetection(async invoke => invoke(`
    new Promise((resolve, reject) => {
        document.head.innerHTML = '';

        const chapterId = window.localStorage.getItem('${chapterIdTokenName}');
        const cfToken = window.localStorage.getItem('${cfTurnstileTokenName}');

        if(cfToken) {
            return resolve(${FetchRedirection.None});
        }

        if (chapterId) {
            window.localStorage.removeItem('${chapterIdTokenName}');
            window.localStorage.removeItem('${cfTurnstileTokenName}');
            document.body.innerHTML = '<div id="cf-turnstile" style="display: grid; height: 100vh; place-items: center;"></div>';
            const script = document.createElement('script');
            script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
            script.onerror = reject;
            script.onload = () => window.turnstile.render('#cf-turnstile', {
                action: 'chapter',
                cData: chapterId,
                'sitekey': '0x4AAAAAAGq7MkCDd7s2XJJd',
                'callback': token => {
                    window.localStorage.setItem('${cfTurnstileTokenName}', token);
                    resolve(${FetchRedirection.Automatic});
                    setTimeout(() => window.location.reload(), 500);
                },
                'before-interactive-callback': () => resolve(${FetchRedirection.Interactive}),
            });
            document.head.appendChild(script);
        }

    });
`), /^https:\/\/mangatempest\.com\/read\//);

@Common.MangaCSS(/^{origin}\/manga\/[^/]+$/, 'meta[property="og:title"]', (el, uri) => ({
    id: uri.pathname.split('/').at(-1),
    title: el.getAttribute('content').trim()
}))
export default class extends DecoratableMangaScraper {

    private readonly apiURL = `${this.URI.origin}/api/v1/`;
    private readonly mangaKey = GetBytesFromUTF8('manga-reader chapter key v1');

    private chapterKeys = new Map<string, CryptoKeyPair>();
    private humanPass: string = undefined;

    public constructor() {
        super('tempestscans', 'Tempest Scans', 'https://mangatempest.com', Tags.Media.Manga, Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Language.Turkish, Tags.Source.Scanlator);
    }

    public override get Icon() {
        return icon;
    }

    public override async FetchMangas(provider: MangaPlugin): Promise<Manga[]> {
        type This = typeof this;
        return Array.fromAsync(async function* (this: This) {
            let cursor: string;
            for (let run = true; run;) {
                const endpoint = [`./manga`, cursor ? `?cursor=${cursor}` : ''].join('');
                const { items, nextCursor } = await FetchJSON<APIMangas>(new Request(new URL(endpoint, this.apiURL)));
                const mangas = items.map(({ slug, title }) => new Manga(this, provider, slug, title));
                nextCursor ? cursor = nextCursor : run = false;
                yield* mangas;
            }
        }.call(this));
    }

    public override async FetchChapters(manga: Manga): Promise<Chapter[]> {
        const chapters = await FetchJSON<APIChapter[]>(new Request(new URL(`./manga/${manga.Identifier}/chapters`, this.apiURL)));
        return chapters.map(({ id, number }) => new Chapter(this, manga, `${id}/${number}`, `Bölüm ${number}`));
    }

    public override async FetchPages(chapter: Chapter): Promise<Page<PageKey>[]> {
        // get pictures
        const [id, number] = chapter.Identifier.split('/');
        const chapterUrl = new URL(`/read/${chapter.Parent.Identifier}/${number}`, this.apiURL);

        const { pages, encrypted } = await FetchJSON<APIChapter>(new Request(new URL(`./chapters/${id}`, this.apiURL)));
        let decryptionKey: string = undefined;

        if (encrypted) {
            const { privateKey, publicKey } = await this.GetChapterECCKeys(id);

            let chapterKeysResponse = await this.RequestChapterDRM(id, publicKey);
            if (!chapterKeysResponse) {
                //turnstile challenge required
                const token = await FetchWindowPreloadScript<string>(new Request(chapterUrl), `
                    localStorage.setItem('${chapterIdTokenName}', '${id}');
                `, `
                    new Promise((resolve, reject) => {
                        const token = localStorage.getItem('${cfTurnstileTokenName}');
                        localStorage.removeItem('${cfTurnstileTokenName}');
                        resolve(token);
                    });
                `);
                chapterKeysResponse = await this.RequestChapterDRM(id, publicKey, token);
            }
            const { serverPublicKey, iv, wrappedKey, pass, readerPass } = chapterKeysResponse;
            this.humanPass = pass;
            pages.forEach(page => page.url = `${page.url}&rp=${readerPass}`);
            decryptionKey = await this.ComputeImageDecryptionKey(privateKey, serverPublicKey, iv, wrappedKey);
        }
        return pages.map(({ url }) => new Page<PageKey>(this, chapter, new URL(url, this.URI), encrypted ? { key: decryptionKey } : undefined));
    }

    public override async FetchImage(page: Page<PageKey>, priority: Priority, signal: AbortSignal): Promise<Blob> {
        const blob = await Common.FetchImageAjax.call(this, page, priority, signal);
        return !page.Parameters.key ? blob : this.DecryptImage(blob, GetBytesFromBase64(page.Parameters.key));
    }

    private async DecryptImage(blob: Blob, key: Uint8Array<ArrayBuffer>): Promise<Blob> {
        const data = new Uint8Array(await blob.arrayBuffer());
        return Common.GetTypedData(await DecryptAES(data.subarray(17), key.buffer, { name: 'AES-GCM', iv: data.subarray(5, 17), additionalData: data.subarray(0, 5) }));
    }

    /**
     * Compute the decryption key for the chapter images using /key endpoint response and ECDH + HKDF
     */
    private async ComputeImageDecryptionKey(privateKey: CryptoKey, serverPublicKey: string, iv: string, wrappedKey: string): Promise<string> {
        const importedServerKey = await crypto.subtle.importKey('raw', GetBytesFromBase64(serverPublicKey), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
        const sharedSecretBits = await crypto.subtle.deriveBits({ name: 'ECDH', public: importedServerKey }, privateKey, 256);
        const hkdfKey = await crypto.subtle.importKey('raw', sharedSecretBits, 'HKDF', false, ['deriveKey']);
        const aesDecryptionKey = await crypto.subtle.deriveKey(
            { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: this.mangaKey },
            hkdfKey, { name: 'AES-GCM', length: 256 }, true, ['decrypt']
        );
        const aesDecryptionKeyRaw = new Uint8Array(await crypto.subtle.exportKey('raw', aesDecryptionKey));
        const decryptedKey = await DecryptAES(GetBytesFromBase64(wrappedKey), aesDecryptionKeyRaw, { name: 'AES-GCM', iv: GetBytesFromBase64(iv) });
        return GetBase64FromBytes(new Uint8Array(decryptedKey));
    }

    /**
     * Fetch the chapter DRM keys from the server, optionally using a turnstile token if required
     */
    private async RequestChapterDRM(chapterIdentifier: string, publicKey: CryptoKey, turnstileToken: string = undefined): Promise<APIChapterKey | null> {
        const humanPass = turnstileToken ? undefined : await this.GetHumanPass();
        if (!humanPass && !turnstileToken) return null;

        const pubkeyBytes = new Uint8Array(await crypto.subtle.exportKey('raw', publicKey));

        // Build the request body conditionally based on what's available
        const requestBody: Record<string, string> = {
            publicKey: GetBase64FromBytes(pubkeyBytes)
        };

        if (humanPass) {
            requestBody.pass = humanPass;
        } else if (turnstileToken) {
            requestBody.turnstile = turnstileToken;
        }

        let result: APIChapterKey = null;

        try {
            result = await FetchJSON<APIChapterKey>(new Request(new URL(`./chapters/${chapterIdentifier}/key`, this.apiURL), {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(requestBody)
            }));
            return result;
        } catch {
            return null;
        }
    }

    /**
     * Get/Generate the ECC key pair for the chapter, caching it for future use
     */
    private async GetChapterECCKeys(chapterIdentifier: string): Promise<CryptoKeyPair> {
        if (this.chapterKeys.has(chapterIdentifier)) return this.chapterKeys.get(chapterIdentifier);
        this.chapterKeys.set(chapterIdentifier, await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, !1, ['deriveBits']));
        return this.chapterKeys.get(chapterIdentifier);
    }

    // Get the cached human pass from cache or from website localStorage
    private async GetHumanPass(): Promise<string> {
        if (this.humanPass) return this.humanPass;
        this.humanPass = await FetchWindowScript(new Request(this.URI), `localStorage.getItem('mr-human-pass') ?? undefined`);
        return this.humanPass;
    }
}