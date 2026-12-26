import { Tags } from '../Tags';
import icon from './RuManhua.webp';
import { Chapter, DecoratableMangaScraper, Manga, type MangaPlugin, Page } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import { FetchJSON, FetchWindowPreloadScript } from '../platform/FetchProvider';

type APIResult<T> = {
    data: T;
};

type APIMangas = APIResult<{
    id: string;
    bookName: string;
}[]>;

type APIChapters = APIResult<{
    chapterid: string;
    chaptername: string;
}[]>;

@Common.MangaCSS(/^{origin}\/[^/]+\/$/, 'div.book-name h1', (el, uri) => ({
    id: uri.pathname.split('/').filter(Boolean).at(-1),
    title: el.textContent.trim()
}))
@Common.ImageAjax()
export default class extends DecoratableMangaScraper {

    public constructor() {
        super('rumanhua', 'RuManhua', 'https://rumanhua2.com', Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Language.Chinese, Tags.Source.Aggregator);
    }

    public override get Icon() {
        return icon;
    }

    public override async FetchMangas(provider: MangaPlugin): Promise<Manga[]> {
        type This = typeof this;
        return Array.fromAsync(async function* (this: This) {
            for (let page = 1, run = true; run; page++) {
                const { data } = await FetchJSON<APIMangas>(new Request(new URL(`/data/sort`, this.URI), {
                    method: 'POST',
                    body: new URLSearchParams({ p: `${page}`, s: '1' })
                }));
                const mangas = (Array.isArray(data) ? data : []).map(({ id, bookName }) => new Manga(this, provider, id, bookName));
                mangas.length > 0 ? yield* mangas : run = false;
            }
        }.call(this));
    }

    public override async FetchChapters(manga: Manga): Promise<Chapter[]> {
        const chapters = await Common.FetchChaptersSinglePageCSS.call(this, manga, 'div.chaplist-box ul li a');
        const { data } = await FetchJSON<APIChapters>(new Request(new URL(`/morechapter`, this.URI), {
            method: 'POST',
            body: new URLSearchParams({ id: manga.Identifier })
        }));
        const moreChapters = (Array.isArray(data) ? data : []).map(({ chapterid, chaptername }) => new Chapter(this, manga, `/${manga.Identifier}/${chapterid}.html`, chaptername));
        return [...chapters, ...moreChapters];
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]> {
        const eventName = crypto.randomUUID();
        const PageScript = `
            new Promise( resolve => {
                    window.addEventListener('${eventName}', event => resolve(event.detail), { once: true });
            });
        `;

        const PagePreloadScript = `
            JSON.parse = new Proxy(JSON.parse, {
                apply(target, thisArg, argArray) {
                    const result = Reflect.apply(target, thisArg, argArray);
                    try{
                        if (Array.isArray(result) && result.every(el => el.length > 0 && el.startsWith('https'))){
                            setInterval(() => window.dispatchEvent(new CustomEvent('${eventName}', { detail: result })), 250);
                        }
                    } catch {}
                    return result;
                }
            });
        `;

        const data = await FetchWindowPreloadScript<string[]>(new Request(new URL(chapter.Identifier, this.URI)), PagePreloadScript, PageScript);
        return data.map(image => new Page(this, chapter, new URL(image), { Referer: this.URI.href }));
    }
}