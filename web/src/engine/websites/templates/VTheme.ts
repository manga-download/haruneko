// VTheme theme by V DEV : https://discord.com/invite/yz3UN72qPd

import { FetchJSON } from '../../platform/FetchProvider';
import { Chapter, DecoratableMangaScraper, type MangaPlugin, Manga } from '../../providers/MangaPlugin';
import * as Common from '../decorators/Common';

type APIManga = {
    post: {
        id: number;
        postTitle: string;
    };
};

type APIMangas = {
    posts: APIManga['post'][];
};

type APIChapters = {
    post: {
        chapters: {
            slug: string;
            number: number;
            title: string;
            isLocked: boolean;
            chapterPurchased: boolean;
            mangaPost: {
                slug: string;
            };
        }[];
    };
};

@Common.PagesSinglePageCSS('section[itemprop="articleBody"] figure img:not([itemprop])')
@Common.ImageAjax(true)
export class VTheme extends DecoratableMangaScraper {

    private apiURL = new URL('//api.' + this.URI.hostname + '/api/', this.URI);

    public WithApiUrl(url: URL): VTheme {
        this.apiURL = url;
        return this;
    }

    public override ValidateMangaURL(url: string): boolean {
        return new RegExpSafe(`^${this.URI.origin}/series/[^/]+$`).test(url);
    }

    public override async FetchManga(provider: MangaPlugin, url: string): Promise<Manga> {
        const { post: { id, postTitle } } = await this.FetchAPI<APIManga>(`./post?postSlug=${url.split('/').at(-1)}`);
        return new Manga(this, provider, `${id}`, postTitle);
    }

    public override async FetchMangas(provider: MangaPlugin): Promise<Manga[]> {
        type This = typeof this;
        return Array.fromAsync(async function* (this: This) {
            for (let page = 1, run = true; run; page++) {
                const { posts } = await this.FetchAPI<APIMangas>(`./query?perPage=100&page=${page}`);
                const mangas = posts.map(({ id, postTitle }) => new Manga(this, provider, `${id}`, postTitle));
                mangas.length > 0 ? yield* mangas : run = false;
            }
        }.call(this));
    }

    public override async FetchChapters(manga: Manga): Promise<Chapter[]> {
        type This = typeof this;
        return Array.fromAsync(async function* (this: This) {
            for (let page = 0, run = true; run; page++) {
                const { post: { chapters: chaptersData } } = await this.FetchAPI<APIChapters>(`./chapters?postId=${manga.Identifier}&take=100&skip=${page * 100}`);
                const chapters = chaptersData
                    .filter(({ isLocked, chapterPurchased }) => !isLocked || chapterPurchased)
                    .map(({ number, title, slug: chapterSlug, mangaPost: { slug: mangaSlug } }) => {
                        title = 'Chapter ' + number + (title ? ` - ${title}` : '');
                        return new Chapter(this, manga, `/series/${mangaSlug}/${chapterSlug}`, title);
                    });
                chapters.length > 0 ? yield* chapters : run = false;
            }
        }.call(this));
    }

    private async FetchAPI<T extends JSONElement>(endpoint: string): Promise<T> {
        return FetchJSON<T>(new Request(new URL(endpoint, this.apiURL), {
            headers: {
                Origin: this.URI.origin, // Origin is necessary for NyxScans, better leave it here
                Referer: this.URI.href,
            }
        }));
    }
}