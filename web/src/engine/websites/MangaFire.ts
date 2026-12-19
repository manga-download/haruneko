import { Tags } from '../Tags';
import icon from './MangaFire.webp';
import { Fetch, FetchWindowPreloadScript } from '../platform/FetchProvider';
import { DecoratableMangaScraper, Manga, Chapter, Page, type MangaPlugin } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import { GetBytesFromHex, GetBytesFromUTF8, GetURLBase64FromBytes } from '../BufferEncoder';

type APIKeys = {
    prefix: string;
    signKey: string;
    decryptionKey: string;
};

type APIResult<T> = {
    data: T;
};

type APIManga = {
    id: string;
    title: string;
};

type APIChapter = {
    id: number;
    number: number;
    name: string;
    language: string;
    type: string;
    pages: {
        items: {
            url: string;
        }[];
    };
};

const chapterLanguageMap = new Map([
    ['en', Tags.Language.English],
    ['es', Tags.Language.Spanish],
    ['es-la', Tags.Language.Spanish],
    ['fr', Tags.Language.French],
    ['ja', Tags.Language.Japanese],
    ['pt-br', Tags.Language.Portuguese]
]);

@Common.ImageAjax()
export default class extends DecoratableMangaScraper {

    private readonly apiURL = `${this.URI.origin}/api/v2/`;
    private apiKeys?: APIKeys;

    public constructor() {
        super('mangafire', 'MangaFire', 'https://mangafire.to', Tags.Language.English, Tags.Language.French, Tags.Language.Japanese, Tags.Language.Portuguese, Tags.Language.Spanish, Tags.Media.Manga, Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Source.Aggregator);
    }

    public override get Icon() {
        return icon;
    }

    public override ValidateMangaURL(url: string): boolean {
        return new RegExpSafe(`^${this.URI.origin}/title/[^/]+$`).test(url);
    }

    public override async FetchMangas(provider: MangaPlugin): Promise<Manga[]> {
        type This = typeof this;
        return Array.fromAsync(async function* (this: This) {
            for (let page = 1, run = true; run; page++) {
                const data = await this.FetchAPI<APIManga[]>(`./titles?page=${page}&limit=60`);
                const mangas = data.map(({ id, title }) => new Manga(this, provider, id, title));
                mangas.length > 0 ? yield* mangas : run = false;
            }
        }.call(this));
    }

    public override async FetchManga(provider: MangaPlugin, url: string): Promise<Manga> {
        const { id, title } = await this.FetchAPI<APIManga>(`./titles/${url.match(/\/title\/([^-]+)/).at(1)}`);
        return new Manga(this, provider, id, title);
    }

    public override async FetchChapters(manga: Manga): Promise<Chapter[]> {

        const volumes = await Array.fromAsync(async function* (this: This) {
            for (let page = 1, run = true; run; page++) {
                const data = await this.FetchAPI<APIChapter[]>(`./titles/${manga.Identifier}/volumes?language=all&page=${page}&limit=200`);
                const chapters = data.map(({ id, language, name, number }) => new Chapter(this, manga, `volumes/${id}`, [`Vol. ${number}`, name, `(${language})`].joinTitleSegments(),
                    ...[chapterLanguageMap.get(language)].filter(Boolean)));
                chapters.length > 0 ? yield* chapters : run = false;
            }
        }.call(this));

        type This = typeof this;
        const chapters = await Array.fromAsync(async function* (this: This) {
            for (let page = 1, run = true; run; page++) {
                const data = await this.FetchAPI<APIChapter[]>(`./titles/${manga.Identifier}/chapters?sort=number&order=desc&page=${page}&limit=200&language=all`);
                const chapters = data.map(({ id, language, name, number, type }) => new Chapter(this, manga, `chapters/${id}`, [`Ch. ${number}`, name, `(${type})`, `(${language})`].joinTitleSegments(),
                    ...[chapterLanguageMap.get(language)].filter(Boolean)));
                chapters.length > 0 ? yield* chapters : run = false;
            }
        }.call(this));
        return [...chapters, ...volumes];
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]> {
        const { pages: { items } } = await this.FetchAPI<APIChapter>(`./${chapter.Identifier}`);
        return items.map(({ url }) => new Page(this, chapter, new URL(url), { Referer: this.URI.href }));
    }

    private async FetchAPI<T extends JSONElement>(endpoint: string): Promise<T> {
        await this.FetchAPIKeys();

        const baseURL = new URL(endpoint, this.apiURL);
        baseURL.searchParams.set('vrf', await this.ComputeVrf(baseURL.pathname + baseURL.search));
        const response = await Fetch(new Request(baseURL, {
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                Referer: this.URI.href,
            }
        }));
        if (!response.headers.get('x-enc')) return response.json() as Promise<T>;

        const encryptedData = new Uint8Array(await response.arrayBuffer());
        const cryptoKey = await crypto.subtle.importKey('raw', GetBytesFromHex(this.apiKeys.decryptionKey), { name: 'AES-GCM' }, false, ['decrypt']);
        const decryptedBuffer = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: encryptedData.slice(0, 12), }, cryptoKey, encryptedData.slice(12));

        //decompress the decrypted data using the Deflate algorithm and parse it as JSON
        const textResponse = await new Response(new Blob([decryptedBuffer]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
        return (<APIResult<T>>JSON.parse(textResponse)).data;
    }

    private async FetchAPIKeys(): Promise<void> {
        if (this.apiKeys) return;
        try {
            const eventName = crypto.randomUUID();
            this.apiKeys = await FetchWindowPreloadScript<APIKeys>(new Request(this.URI), `
                (() => {
                    const keys = { prefix: '', signKey: '', decryptionKey: '' };
                    let publishing = false;
                    const publish = () => {
                        if (publishing || !keys.prefix || !keys.signKey || !keys.decryptionKey) return;
                        publishing = true;
                        setInterval(() => window.dispatchEvent(new CustomEvent('${eventName}', { detail: keys })), 250);
                    };
                    const inspectURL = value => {
                        const url = new URL(value instanceof Request ? value.url : value, location.href);
                        if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return;
                        const token = url.searchParams.get('vrf');
                        if (token) keys.prefix = token.split('.')[0];
                        publish();
                    };
                    window.fetch = new Proxy(window.fetch, {
                        apply(target, thisArg, args) {
                            inspectURL(args[0]);
                            return Reflect.apply(target, thisArg, args);
                        }
                    });
                    XMLHttpRequest.prototype.open = new Proxy(XMLHttpRequest.prototype.open, {
                        apply(target, thisArg, args) {
                            inspectURL(args[1]);
                            return Reflect.apply(target, thisArg, args);
                        }
                    });
                    const subtlePrototype = Object.getPrototypeOf(crypto.subtle);
                    const descriptor = Object.getOwnPropertyDescriptor(subtlePrototype, 'importKey');
                    if (descriptor && typeof descriptor.value === 'function' && descriptor.configurable) {
                        Object.defineProperty(subtlePrototype, 'importKey', {
                            ...descriptor,
                            value: new Proxy(descriptor.value, {
                                apply(target, thisArg, args) {
                                    const [format, keyData, algorithm] = args;
                                    const name = typeof algorithm === 'string' ? algorithm : algorithm?.name;
                                    if (format === 'raw' && (name === 'HMAC' || name === 'AES-GCM')) {
                                        const bytes = keyData instanceof ArrayBuffer ? new Uint8Array(keyData) : ArrayBuffer.isView(keyData) ? new Uint8Array(keyData.buffer, keyData.byteOffset, keyData.byteLength) : null;
                                        if (bytes) keys[name === 'HMAC' ? 'signKey' : 'decryptionKey'] = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
                                        publish();
                                    }
                                    return Reflect.apply(target, thisArg, args);
                                }
                            })
                        });
                    }
                })();
            `, `
                new Promise(resolve => {
                    window.addEventListener('${eventName}', event => resolve(event.detail), { once: true });
                });
            `);
        } catch (error) {
            this.apiKeys = undefined;
            throw error;
        }
    }

    /**
     * Computes the VRF token for a given path+search.
     */
    private async ComputeVrf(endpoint: string): Promise<string> {
        const { prefix, signKey } = this.apiKeys;
        const period = Math.floor(Math.floor(Date.now() / 1000) / 600).toString(36);
        const message = `${period}\n${endpoint}`;
        const cryptoKey = await crypto.subtle.importKey('raw', GetBytesFromHex(signKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
        const signatureBuffer = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, GetBytesFromUTF8(message)));
        return `${prefix}.${period}.${GetURLBase64FromBytes(signatureBuffer).slice(0, 16)}`;
    }
}
