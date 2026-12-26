import { Chapter, DecoratableMangaScraper, Manga, type MangaPlugin, Page } from '../../providers/MangaPlugin';
import { Fetch, FetchNextProps, FetchJSON } from '../../platform/FetchProvider';
import { GetBytesFromUTF8, GetUTF8FromBytes, GetBytesFromBase64 } from '../../BufferEncoder';
import { XOR } from '../../Crypto';
import type { Priority } from '../../taskpool/DeferredTask';
import { Exception } from '../../Error';
import { WebsiteResourceKey as R } from '../../../i18n/ILocale';

type APIManga = {
    slug: string;
    title: string;
};

type JSONManga = {
    ssrWebtoon: APIManga;
    ssrChapters: {
        number: number;
        title: string;
    }[];
};

type JSONPages = {
    initialChapter?: {
        _enc: string;
        pages: string[];
        page_image_paths: string[];
    };
};

export class KairatoonBase extends DecoratableMangaScraper {

    readonly #apiURL = `${this.URI.origin}/api/`;
    readonly #key = GetBytesFromUTF8('kaira_sec_v2_d4f91e8b3c');

    protected GetPageURL(_page: string): URL {
        return new URL(_page, this.URI); //default method, both website do their own stuff
    }

    public override ValidateMangaURL(url: string): boolean {
        return new RegExpSafe(`^${this.URI.origin}/webtoon/[^/]+$`).test(url);
    }

    public override async FetchManga(provider: MangaPlugin, url: string): Promise<Manga> {
        const { ssrWebtoon: { slug, title } } = await FetchNextProps<JSONManga>(new Request(new URL(url)));
        return new Manga(this, provider, `/webtoon/${slug}`, title);
    }

    public override async FetchMangas(provider: MangaPlugin): Promise<Manga[]> {
        type This = typeof this;
        return Array.fromAsync(async function* (this: This) {
            for (let page = 1, run = true; run; page++) {
                const data = await FetchJSON<APIManga[]>(new Request(new URL(`./webtoons?sort=newest&limit=24&page=${page}`, this.#apiURL)));
                const mangas = data.map(({ slug, title }) => new Manga(this, provider, `/webtoon/${slug}`, title));
                mangas.length > 0 ? yield* mangas : run = false;
            }
        }.call(this));
    }

    public override async FetchChapters(manga: Manga): Promise<Chapter[]> {
        const { ssrChapters } = await FetchNextProps<JSONManga>(new Request(new URL(manga.Identifier, this.URI)));
        return ssrChapters
            .sort((self, other) => other.number - self.number)
            .map(({ number, title }) => new Chapter(this, manga, `${manga.Identifier}/bolum-${number}`, title));
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]> {
        const { initialChapter } = await FetchNextProps<JSONPages>(new Request(new URL(chapter.Identifier, this.URI)));
        if (!initialChapter) throw new Exception(R.Plugin_Common_Chapter_UnavailableError);

        const { _enc, pages, page_image_paths } = initialChapter;
        return (() => {
            if (_enc) return <string[]>JSON.parse(GetUTF8FromBytes(XOR(GetBytesFromBase64(_enc), this.#key)));
            if (pages?.length) return pages;
            if (page_image_paths?.length) return page_image_paths;
        })().map(page => new Page(this, chapter, this.GetPageURL(page), { Referer: this.URI.href }));
    }

    public override async FetchImage(page: Page, priority: Priority, signal: AbortSignal): Promise<Blob> {
        return this.imageTaskPool.Add(async () => {
            const headers = {
                'Referer': page.Parameters.Referer,
                'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
                'Sec-Fetch-Dest': 'image',
                'Sec-Fetch-Mode': 'no-cors',
                'Sec-Fetch-Site': 'same-origin',
            };
            return Fetch(new Request(page.Link, { signal, headers })).then(response => response.blob());
        }, priority, signal);
    }
}