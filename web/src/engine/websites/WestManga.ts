import { Tags } from '../Tags';
import icon from './WestManga.webp';
import { Chapter, DecoratableMangaScraper, Manga, Page, type MangaPlugin } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import { FetchJSON } from '../platform/FetchProvider';
import { Delay } from '../BackgroundTimers';

type APIResult<T> = {
    data: T | null;
};

type APIManga = {
    slug: string;
    title: string;
};

type APIChapters = {
    chapters: {
        number: string,
        slug: string;
    }[];
};

type APIPages = {
    images: string[];
};

type VisitToken = {
    token: string;
    expiresAt: number;
};

function CleanTitle(title: string): string {
    return title.replace(/bahasa indonesia/i, '').trim();
}

@Common.ImageAjax(true)
export default class extends DecoratableMangaScraper {

    #visitToken: VisitToken = undefined;
    private readonly apiURL = `${this.URI.origin}/api/`;

    public constructor() {
        super('westmanga', 'WestManga', 'https://v1.westmanga.my', Tags.Media.Manga, Tags.Media.Manhua, Tags.Media.Manhwa, Tags.Language.Indonesian, Tags.Source.Aggregator);
    }

    public override get Icon() {
        return icon;
    }

    public override ValidateMangaURL(url: string): boolean {
        return new RegExpSafe(`^${this.URI.origin}/comic/[^/]+$`).test(url);
    }

    public override async FetchManga(provider: MangaPlugin, url: string): Promise<Manga> {
        const { data: { slug, title } } = await this.FetchAPI<APIManga>(`./comic/${url.split('/').at(-1)}`);
        return new Manga(this, provider, slug, CleanTitle(title));
    }

    public override async FetchMangas(provider: MangaPlugin): Promise<Manga[]> {
        type This = typeof this;
        return Array.fromAsync(async function* (this: This) {
            for (let page = 1, run = true; run; page++) {
                await Delay(500);
                const { data } = await this.FetchAPI<APIManga[]>(`./contents?page=${page}`);
                const mangas = data ? data.map(({ slug, title }) => new Manga(this, provider, slug, CleanTitle(title))) : [];
                mangas.length > 0 ? yield* mangas : run = false;
            }
        }.call(this));
    }

    public override async FetchChapters(manga: Manga): Promise<Chapter[]> {
        const { data: { chapters } } = await this.FetchAPI<APIChapters>(`./comic/${manga.Identifier}`);
        return chapters.map(({ slug, number }) => new Chapter(this, manga, slug, number));
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]> {
        const { data: { images } } = await this.FetchAPI<APIPages>(`./v/${chapter.Identifier}`);
        return images.map(image => new Page(this, chapter, new URL(image, this.URI), { Referer: this.URI.href }));
    }

    private async FetchAPI<T extends JSONElement>(endpoint: string): Promise<APIResult<T>> {
        if (!this.#visitToken || this.#visitToken.expiresAt <= Date.now()) {
            const { token, expiresAt, expires_at } = await FetchJSON<{ token: string; expiresAt?: number; expires_at?: number }>(new Request(new URL('./visit-token', this.apiURL)));
            const expiresAtValue = expiresAt ?? expires_at;
            const expiresAtMs = expiresAtValue === undefined ? Number.MAX_SAFE_INTEGER : expiresAtValue < 1_000_000_000_000 ? expiresAtValue * 1000 : expiresAtValue;
            this.#visitToken = { token, expiresAt: expiresAtMs };
        }

        return FetchJSON<APIResult<T>>(new Request(new URL(endpoint, this.apiURL), {
            headers: {
                'Referer': this.URI.href,
                'X-WM-Visit': this.#visitToken.token,
                'Sec-Fetch-Dest': 'empty',
                'Sec-Fetch-Mode': 'cors',
                'Sec-Fetch-Site': 'same-origin'
            }
        }));
    }
}