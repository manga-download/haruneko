import { Tags } from '../Tags';
import icon from './SleptManga.webp';
import { Chapter, DecoratableMangaScraper, type Manga, Page } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import { FetchNextJS, FetchWindowPreloadScript } from '../platform/FetchProvider';

type HydratedChapters = {
    chapters: {
        number: number;
    }[];
};

type APIPages = {
    images: {
        url: string;
    }[];
};

@Common.MangaCSS(/^{origin}\/man(hw|hu|g)a\/[^/]+$/, 'meta[property="og:image:alt"]')
@Common.MangasMultiPageCSS('div.panel-card div.grid h3 a:not([href*="/novel/"])', Common.PatternLinkGenerator('/browse?page={page}'))
@Common.ImageElement(true)
export default class extends DecoratableMangaScraper {

    private readonly apiURL = `${this.URI.origin}/api/`;

    public constructor() {
        super('sleptmanga', 'Slept Manga', 'https://sleptmanga.com.tr', Tags.Media.Manga, Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Language.Turkish, Tags.Source.Scanlator);
    }

    public override get Icon() {
        return icon;
    }

    public override async FetchChapters(manga: Manga): Promise<Chapter[]> {
        const { chapters } = await FetchNextJS<HydratedChapters>(new Request(new URL(manga.Identifier, this.URI)), data => 'chapters' in data);
        return chapters
            .sort((self, other) => other.number - self.number)
            .map(({ number }) => new Chapter(this, manga, `${manga.Identifier}/${number}`, `Bölüm ${number}`));
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]> {
        const eventName = crypto.randomUUID();
        const { images } = await FetchWindowPreloadScript<APIPages>(new Request(new URL(chapter.Identifier, this.URI)), `
            (() => {
                Response.prototype.json = new Proxy(Response.prototype.json, {
                    async apply(target, thisArg, args) {
                        const result = await Reflect.apply(target, thisArg, args);
                        if (result?.images && Array.isArray(result.images)) {
                            setInterval(() => window.dispatchEvent(new CustomEvent('${eventName}', { detail: result })), 250);
                        }
                        return result;
                    }
                });
            })();
        `, `
            new Promise(resolve => {
                window.addEventListener('${eventName}', event => resolve(event.detail), { once: true });
            });
        `);
        return images.map(({ url }) => new Page(this, chapter, new URL(url, this.URI), { Referer: this.URI.href }));
    }
}