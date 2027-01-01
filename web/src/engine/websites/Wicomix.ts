import { Tags } from '../Tags';
import icon from './Wicomix.webp';
import { Chapter, DecoratableMangaScraper, Manga, Page, type MangaPlugin } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import { FetchJSON } from '../platform/FetchProvider';
import { GetBytesFromUTF8, GetHexFromBytes } from '../BufferEncoder';

type APIManga = {
    slug: string;
    title: string;
};

type APIMangas = {
    comics: APIManga[];
};

type APIChapters = {
    chapters: {
        number: number;
        title?: string;
        id: string;
    }[];
};

type APIPages = {
    pages: {
        image_url: string;
    }[];
};

@Common.MangaCSS(/^{origin}\/manga\/[^/]+$/, 'p.rb-migalha span', (el, uri) => ({
    id: uri.pathname.split('/').at(-1),
    title: el.textContent.trim()
}))
@Common.ImageAjax(true)
export default class extends DecoratableMangaScraper {

    private readonly apiURL = 'https://xodneo.site/api/v1/';
    private readonly siteId = '00000000-0000-0000-0000-000000000003';

    public constructor() {
        super('wicomix', 'Wicomix', 'https://loobyt.org', Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Language.Portuguese, Tags.Source.Aggregator, Tags.Accessibility.RegionLocked);
    }

    public override get Icon() {
        return icon;
    }

    public override async FetchMangas(provider: MangaPlugin): Promise<Manga[]> {
        type This = typeof this;
        return Array.fromAsync(async function* (this: This) {
            for (let page = 1, run = true; run; page++) {
                const { comics } = await this.FetchAPI<APIMangas>(`./comics?per_page=100&page=${page}`);
                const mangas = comics.map(({ slug, title }) => new Manga(this, provider, slug, title));
                mangas.length > 0 ? yield* mangas : run = false;
            }
        }.call(this));
    }

    public override async FetchChapters(manga: Manga): Promise<Chapter[]> {
        const { chapters } = await this.FetchAPI<APIChapters>(`./comics/slug/${manga.Identifier}/chapters?per_page=10000&sort=newest`);
        return chapters.map(({ number, id }) => new Chapter(this, manga, id, ['Capítulo', number].joinTitleSegments()));
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]> {
        const { pages } = await this.FetchAPI<APIPages>(`./chapters/${chapter.Identifier}?skip_view=true`);
        return pages.map(({ image_url: url }) => new Page(this, chapter, new URL(url)));
    }

    private async FetchAPI<T extends JSONElement>(endpoint: string): Promise<T> {
        const url = new URL(endpoint, this.apiURL);
        const timestamp = Math.floor(Date.now() / 1000);
        return FetchJSON<T>(new Request(url, {
            headers: {
                'Referer': this.URI.href,
                'Origin': this.URI.origin,
                'X-Timestamp': `${timestamp}`,
                'X-Signature': await this.Sign(url.pathname, 'GET', timestamp),
                'X-Site-Id': this.siteId,
                'X-App-version': '2.0.6',
                'X-Catalog-Language': 'pt-br'
            }
        }));
    }

    private async Sign(pathname: string, method: string, timestamp: number): Promise<string> {
        const key = await crypto.subtle.importKey('raw', GetBytesFromUTF8('d6e9d68312aec904225d4aedaeff9dc27eb84ee0294db3c4d5272b775eb8a723'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
        const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, GetBytesFromUTF8([`${timestamp}`, method, pathname].join(''))));
        return `mob.${GetHexFromBytes(signature)}`;
    }
}