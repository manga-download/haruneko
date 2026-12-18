import { Tags } from '../Tags';
import icon from './MangaFire.webp';
import { Fetch } from '../platform/FetchProvider';
import { DecoratableMangaScraper, Manga, Chapter, Page, type MangaPlugin } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import { GetBytesFromHex, GetBytesFromUTF8, GetURLBase64FromBytes } from '../BufferEncoder';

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
        const cryptoKey = await crypto.subtle.importKey('raw', GetBytesFromHex('fd1e30c3f0f86c0abffaa9cbf6b438aba00cfaf91b35c9ea74121091f9f96211'), { name: 'AES-GCM' }, false, ['decrypt']);
        const decryptedBuffer = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: encryptedData.slice(0, 12), }, cryptoKey, encryptedData.slice(12));

        //decompress the decrypted data using the Deflate algorithm and parse it as JSON
        const textResponse = await new Response(new Blob([decryptedBuffer]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
        return (<APIResult<T>>JSON.parse(textResponse)).data;
    }

    /**
     * Computes the VRF token for a given path+search.
     */
    private async ComputeVrf(endpoint: string): Promise<string> {
        const period = Math.floor(Math.floor(Date.now() / 1000) / 600).toString(36);
        const message = `${period}\n${endpoint}`;
        const cryptoKey = await crypto.subtle.importKey('raw', GetBytesFromHex('ab5fafa92a2fd78868564e96b5e8998c7e5c712456f877343b7ab2c4ea99e802'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
        const signatureBuffer = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, GetBytesFromUTF8(message)));
        return `bss.${period}.${GetURLBase64FromBytes(signatureBuffer).slice(0, 16)}`;
    }
}
