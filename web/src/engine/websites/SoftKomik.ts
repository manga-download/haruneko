import { Tags } from '../Tags';
import icon from './SoftKomik.webp';
import * as Common from './decorators/Common';
import { type Chapter, DecoratableMangaScraper, Manga, Page, type MangaPlugin } from '../providers/MangaPlugin';
import { FetchJSON, FetchWindowPreloadScript } from '../platform/FetchProvider';
import { Delay } from '../BackgroundTimers';

type APIMangas = {
    data: {
        title: string;
        title_slug: string;
    }[];
};

type ChapterData = {
    imgList: string[];
    imgHeaders: boolean;
    data: {
        Gd1?: boolean;
        data: {
            backBS3?: boolean;
            storageInter2?: boolean;
        };
    };
};

type TokenData = {
    token: string;
    sign: string;
    ex: number;
};

class DRMProvider {

    #auth: TokenData = undefined;

    constructor(private readonly uri: URL, private readonly api: URL) { }

    private async RefreshToken(): Promise<void> {

        if (this.#auth?.ex > Date.now()) return;

        const eventName = crypto.randomUUID();
        this.#auth = await FetchWindowPreloadScript<TokenData>(new Request(new URL('/komik/list', this.uri)), `
            JSON.parse = new Proxy(JSON.parse, {
                apply: function(target, thisArg, argArray) {
                    const result = Reflect.apply(target, thisArg, argArray);
                    if (result?.token && result?.sign && result?.ex) {
                        setInterval(() => window.dispatchEvent(new CustomEvent('${eventName}', { detail: result })), 250);
                    }
                    return result;
                }
            });
        `, `
            new Promise(resolve => window.addEventListener('${eventName}', event => resolve(event.detail), { once: true }));
        `);
    }

    public async FetchSigned<T extends JSONElement>(endpoint: string): Promise<T> {
        await this.RefreshToken();
        return FetchJSON<T>(new Request(new URL(endpoint, this.api), {
            headers: {
                'Referer': this.uri.href,
                'X-Token': this.#auth.token,
                'X-Sign': this.#auth.sign,
            }
        }));
    }
}

@Common.MangaCSS(/^{origin}\/[^/]+$/, 'div.bg-content.title h1', (element, uri) => ({ id: uri.pathname.split('/').at(-1), title: element.textContent.trim() }))
@Common.ChaptersSinglePageJS(`[...document.querySelectorAll('div.chapter-list a')].map(anchor => ({ id: anchor.pathname, title: anchor.textContent.trim() }))`, 1500)
@Common.ImageAjax()
export default class extends DecoratableMangaScraper {
    #drm: DRMProvider = new DRMProvider(this.URI, new URL('https://v2.softkomik.org/'));

    public constructor() {
        super('softkomik', 'Softkomik', 'https://softkomik.app', Tags.Media.Manga, Tags.Media.Manhua, Tags.Media.Manhwa, Tags.Language.Indonesian, Tags.Source.Aggregator, Tags.Accessibility.RegionLocked);
    }

    public override get Icon() {
        return icon;
    }

    public override async FetchMangas(provider: MangaPlugin): Promise<Manga[]> {
        type This = typeof this;
        return Array.fromAsync(async function* (this: This) {
            for (let page = 1, run = true; run && page; page++) {
                const { data } = await this.#drm.FetchSigned<APIMangas>(`./komik?sortBy=newKomik&limit=40&page=${page}`);
                const mangas = data.map(({ title, title_slug: slug }) => new Manga(this, provider, slug, title.trim()));
                mangas.length > 0 ? yield* mangas : run = false;
                await Delay(1000);
            }
        }.call(this));
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]> {
        const request = new Request(new URL(chapter.Identifier, this.URI));
            new Promise(resolve => {
                const containers = document.body.querySelectorAll('div[data-reader-page-index]');
                // TODO: Scroll will not work in NW when window is hidden
        const eventName = crypto.randomUUID();
        const { imgList, imgHeaders, data: { Gd1, data: { backBS3, storageInter2 } } } = await FetchWindowPreloadScript<ChapterData>(request, `
            JSON.parse = new Proxy(JSON.parse, {
                apply: function(target, thisArg, argArray) {
                    const result = Reflect.apply(target, thisArg, argArray);
                    if (result?.imgList) {
                        setInterval(() => window.dispatchEvent(new CustomEvent('${eventName}', { detail: result })), 250);
                    }
                    return result;
                }
            });
        `, `
            new Promise(resolve => window.addEventListener('${eventName}', event => {
                const { imgList, data } = event.detail;
                resolve({ imgList, data, imgHeaders: window.__NEXT_DATA__.props.pageProps.imgHeaders });
            }, { once: true }));
        `);
        const host = imgHeaders || storageInter2 && !backBS3 && !Gd1 ? 'https://image.komik.im/softkomik/' : 'https://psy1.komik.im/';
        return imgList.map(path => {
            const link = new URL(path.replace(/^\/+/, ''), host);
            link.searchParams.set('id', 'T4Kmwztku');
            return new Page(this, chapter, link, { Referer: this.URI.href });
        });
    }
}