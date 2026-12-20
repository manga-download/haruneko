import { Tags } from '../Tags';
import icon from './TempleScan.webp';
import { type Chapter, DecoratableMangaScraper, Page } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import { FetchWindowPreloadScript } from '../platform/FetchProvider';

@Common.MangaCSS<HTMLMetaElement>(/^{origin}\/comic\/[^/]+$/, 'head meta[property="og:title"]')
@Common.MangasMultiPageCSS('div.grid div.w-full > a:has(h2)', Common.PatternLinkGenerator('/comics?page={page}'))
@Common.ChaptersSinglePageCSS<HTMLAnchorElement>('ul#chapter-list li a', undefined, anchor => ({
    id: anchor.pathname,
    title: anchor.querySelector('span.truncate').textContent.trim()
}))
@Common.ImageAjax(true)
export default class extends DecoratableMangaScraper {

    private readonly apiURL = 'https://api.templetoons.com/api/';

    public constructor() {
        super('templescan', 'TempleScan', 'https://templecomic.com', Tags.Media.Manga, Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Language.English, Tags.Source.Scanlator);
    }

    public override get Icon() {
        return icon;
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]> {
        const images = await FetchWindowPreloadScript<string[]>(new Request(new URL(chapter.Identifier, this.URI)), `
            (() => {
            	window.IntersectionObserver = class IntersectionObserver extends window.IntersectionObserver {
            		constructor(callback, options) {
            			super(callback, options);
                        this._callback = callback;
            		}
                    observe(element) {
                        super.observe(element);
                        this._callback([{
           					target: element,
           					isIntersecting: true,
           					intersectionRatio: (Math.random() + 2) / 3,
           					boundingClientRect: {},
           					intersectionRect: {},
           					rootBounds: null,
           					time: performance.now()
                        }], this);
                    };
            	};
            })();
        `, `
            new Promise(resolve => {
                const containers = document.body.querySelectorAll('div[data-index]');
                setInterval(() => {
                    const images = document.body.querySelectorAll('div[data-index] img[data-nimg]:not([src=""])');
                    if (images.length === containers.length) resolve([...images].map(({ src }) => src));
                }, 250);
           });
       `, 2500);
        return images.map(link => new Page(this, chapter, new URL(link, this.URI)));
    }
}