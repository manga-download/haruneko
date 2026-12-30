import { Tags } from '../Tags';
import icon from './TempleScan.webp';
import { Chapter, DecoratableMangaScraper, Manga, type MangaPlugin, Page } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import { FetchCSS, FetchHTML, FetchJSON, FetchNextJS } from '../platform/FetchProvider';

type HydratedChapters = {
    chapters: {
        name: string;
        slug: string;
    }[];
};

type APIPages = {
    images: string[];
};

@Common.ImageAjax(true)
export default class extends DecoratableMangaScraper {

    private readonly apiURL = `${this.URI.origin}/api/`;

    public constructor() {
        super('templescan', 'TempleScan', 'https://templecomic.com', Tags.Media.Manga, Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Language.English, Tags.Source.Scanlator);
    }

    public override get Icon() {
        return icon;
    }

    public override ValidateMangaURL(url: string): boolean {
        return new RegExpSafe(`^${this.URI.origin}/comic/[^/]+$`).test(url);
    }

    public override async FetchManga(provider: MangaPlugin, url: string): Promise<Manga> {
        const mangaUrl = new URL(url);
        const [element] = await FetchCSS<HTMLMetaElement>(new Request(mangaUrl, {
            headers: {
                'Sec-Fetch-Dest': 'document',
                'Sec-Fetch-Mode': 'navigate',
                'Sec-Fetch-Site': 'same-origin'
            }
        }), 'meta[property="og:title"]');
        return new Manga(this, provider, mangaUrl.pathname, element.getAttribute('content').trim());
    }

    public override async FetchMangas(provider: MangaPlugin): Promise<Manga[]> {
        type This = typeof this;
        return Array.fromAsync(async function* (this: This) {
            for (let page = 1, run = true; run; page++) {
                const doc = await FetchHTML(new Request(new URL(`./comics?page=${page}`, this.URI), {
                    headers: {
                        'Sec-Fetch-Dest': 'document',
                        'Sec-Fetch-Mode': 'navigate',
                        'Sec-Fetch-Site': 'same-origin'
                    }
                }));
                run = doc.querySelector('ol li:last-of-type a') !== null;
                const elements = [...doc.querySelectorAll<HTMLAnchorElement>('div.grid article a[data-catalog-card]')];
                const mangas = elements.map(anchor => new Manga(this, provider, anchor.pathname, anchor.querySelector('h3').textContent.trim()));
                yield* mangas;
            }
        }.call(this));
    }

    public override async FetchChapters(manga: Manga): Promise<Chapter[]> {
        const { chapters } = await FetchNextJS<HydratedChapters>(new Request(new URL(manga.Identifier, this.URI), {
            headers: {
                'Sec-Fetch-Dest': 'document',
                'Sec-Fetch-Mode': 'navigate',
                'Sec-Fetch-Site': 'same-origin'
            }
        }), data => 'chapters' in data && Array.isArray(data['chapters']));
        return chapters.map(({ name, slug }) => new Chapter(this, manga, `${manga.Identifier}/${slug}`, name));
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]> {
        const { token } = await FetchNextJS<{ token: string }>(new Request(new URL(chapter.Identifier, this.URI), {
            headers: {
                'Sec-Fetch-Dest': 'document',
                'Sec-Fetch-Mode': 'navigate',
                'Sec-Fetch-Site': 'same-origin'
            }
        }), data => 'token' in data);
        const { images } = await FetchJSON<APIPages>(new Request(new URL(`./chapter-images?t=${token}`, this.apiURL), {
            headers: {
                'Sec-Fetch-Dest': 'empty',
                'Sec-Fetch-Mode': 'cors',
                'Sec-Fetch-Site': 'same-origin',
                'Referer': this.URI.href
            }
        }));
        return images.map(image => new Page(this, chapter, new URL(image, this.URI)));
    }
}