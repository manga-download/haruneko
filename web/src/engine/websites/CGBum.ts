import { Tags } from '../Tags';
import icon from './CGBum.webp';
import { type Chapter, DecoratableMangaScraper, Page } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import * as MangaStream from './decorators/WordPressMangaStream';
import { FetchWindowPreloadScript } from '../platform/FetchProvider';

@MangaStream.MangaCSS(/^{origin}\/komik\/[^\/]+$/, 'div.comic-info h1')
@Common.MangasMultiPageCSS('article.comic-card h3.comic-card-title a', Common.PatternLinkGenerator('/daftar-komik?page={page}'))
@Common.ChaptersSinglePageCSS('div.chapter-grid a')
@Common.ImageAjax()
export default class extends DecoratableMangaScraper {

    public constructor() {
        super('cgbum', 'CGBum', 'https://cgbum.com', Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Media.Manga, Tags.Language.Indonesian, Tags.Source.Aggregator);
    }

    public override get Icon() {
        return icon;
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]> {
        const eventName = crypto.randomUUID();
        const images = await FetchWindowPreloadScript<string[]>(new Request(new URL(chapter.Identifier, this.URI)), `
            JSON.parse = new Proxy(JSON.parse, {
                apply(target, thisArg, argArray) {
                    const result = Reflect.apply(target, thisArg, argArray);
                    try{
                        if (Array.isArray(result) && result.length === 3 && Array.isArray(result[0]) && Array.isArray(result[1]) && /[a-z0-9]+/.test(result[2])) {
                            const base = result[0];
                            const images = result[1].map(path => base + path[1]);
                            setInterval(() => window.dispatchEvent(new CustomEvent('${eventName}', { detail: images })), 250);
                        }
                    } catch {}
                    return result;
                }
            });
        `, `
            new Promise(resolve => {
                window.addEventListener('${eventName}', event => resolve(event.detail), { once: true });
            });
        `, 0, 30_000);
        return images.map(image => new Page(this, chapter, new URL(image, this.URI)), { Referer: this.URI.href });
    }
}