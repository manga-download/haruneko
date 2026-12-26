import { Tags } from '../Tags';
import icon from './MangaTR.webp';
import { DecryptAES, HashUTF8 } from '../Crypto';
import { LCG } from '../Random';
import { GetBytesFromBase64, GetHexFromBytes } from '../BufferEncoder';
import { FetchHTML, FetchWindowPreloadScript, FetchWindowScript } from '../platform/FetchProvider';
import { Chapter, DecoratableMangaScraper, Manga, type MangaPlugin, Page } from '../providers/MangaPlugin';
import { AddAntiScrapingDetection, FetchRedirection } from '../platform/AntiScrapingDetection';
import type { Priority } from '../taskpool/DeferredTask';
import DeScramble from '../transformers/ImageDescrambler';
import * as Common from './decorators/Common';

type PanelPage = {
    i: number;
    u: string;
    k?: number;
    m?: number;
    c?: number[];
    x?: string;
    n?: string;
};

type PageInfo = PanelPage & {
    Referer: string;
    v?: number;
};

const stripPermutations: number[][] = [];
for (let a = 0; a < 4; a++) {
    for (let b = 0; b < 4; b++) {
        if (b === a) continue;
        for (let c = 0; c < 4; c++) {
            if (c === a || c === b) continue;
            stripPermutations.push([a, b, c, 6 - a - b - c]);
        }
    }
}

AddAntiScrapingDetection(async (invoke) => {
    const result = await invoke<boolean>(`document.title === 'Bot Koruması' && document.querySelector('canvas#sliderCanvas') != undefined`);
    return result ? FetchRedirection.Interactive : undefined;
}, /^https:\/\/manga-tr\.com/);

export default class extends DecoratableMangaScraper {
    public constructor() {
        super('mangatr', 'Manga-TR', 'https://manga-tr.com', Tags.Media.Manga, Tags.Media.Manhwa, Tags.Language.Turkish, Tags.Source.Aggregator);
    }

    public override get Icon() {
        return icon;
    }

    public override async Initialize(): Promise<void> {
        return FetchWindowScript(new Request(new URL('/manga-list.html', this.URI)), `
            // The 'read_only' cookie is HttpOnly => Cannot be replaced via cookieStore.set('read_type', '1'), only via HTTP response
            fetch('/app/manga/controllers/cont.readType.php', {
                method: 'POST',
                body: new URLSearchParams({ action: 'type', type: '1' }),
                headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
            });
        `);
    }

    public override ValidateMangaURL(url: string): boolean {
        return new RegExpSafe(`^${this.URI.origin}/[^/]+\.html$`).test(url);
    }

    public override async FetchManga(provider: MangaPlugin, url: string): Promise<Manga> {
        const uri = new URL(url);
        const title = await FetchWindowScript<string>(new Request(uri), `document.querySelector('.bento-hero-title').textContent.trim()`, 1500);
        return new Manga(this, provider, uri.pathname, title);
    }

    public override async FetchMangas(provider: MangaPlugin): Promise<Manga[]> {
        const mangas = await FetchWindowScript<{ id: string, title: string }[]>(new Request(new URL('/manga-list.html', this.URI)), `
                [...document.querySelectorAll('a.la-manga-item:not([data-original-title=""])')].map( manga => ({ id: manga.pathname, title: manga.dataset.originalTitle.trim()  }));
        `, 1500);
        return mangas.map(({ id, title }) => new Manga(this, provider, id, title));
    }

    public override async FetchChapters(manga: Manga): Promise<Chapter[]> {
        const uri = new URL(manga.Identifier, this.URI);
        const eventName = crypto.randomUUID();
        const preload = `
            crypto.subtle.digest = new Proxy( crypto.subtle.digest, {
                apply(target, thisArg, argArray) {
                    try {
                        const { tur, manga } = document.querySelector('#results')?.dataset;
                        const result = { tur, raw: new TextDecoder().decode(new Uint8Array(argArray[1])) };
                        if (manga && result.raw.startsWith(manga)) setInterval(() => window.dispatchEvent(new CustomEvent('${eventName}', { detail: result })), 250);
                    } catch { }
                    return Reflect.apply(target, crypto.subtle, argArray);
                }
            });
        `;
        const script = `new Promise(resolve => window.addEventListener('${eventName}', event => resolve(event.detail), { once: true }));`;

        const { raw, tur } = await FetchWindowPreloadScript<{ tur: string, raw: string }>(new Request(uri), preload, script, 0);
        const [mangaSlug, seed] = raw.split('_');
        type This = typeof this;
        return Array.fromAsync(async function* (this: This) {
            for (let page = 1, run = true; run; page++) {
                const { ts, sig } = await this.Sign(mangaSlug, seed);
                const dom = await FetchHTML(new Request(new URL('/cek/fetch_pages_manga.php', this.URI), {
                    headers: {
                        'Referer': uri.href,
                        'Origin': this.URI.origin, // TODO: really required?
                        'X-Requested-With': 'XMLHttpRequest',
                        'Sec-Fetch-Site': 'same-origin',
                        'Sec-Fetch-Dest': 'empty',
                        'Sec-Fetch-Mode': 'cors',
                    },
                    credentials: 'include',
                    method: 'POST',
                    body: new URLSearchParams({
                        manga: mangaSlug,
                        page: `${page}`,
                        tur,
                        _t: `${ts}`,
                        _sig: sig
                    }),
                }));

                const chapters = [...dom.querySelectorAll<HTMLAnchorElement>('a.bento-ep-title-link')].map(anchor => {
                    return new Chapter(this, manga, anchor.pathname, anchor.text.replace(manga.Title, '').trim() || anchor.text.trim());
                });
                yield* chapters;

                run = dom.querySelector<HTMLInputElement>('input#has-more-chapters')?.value === '1';
            }
        }.call(this));
    }

    private async Sign(mangaSlug: string, seed: string) {
        const ts = Math.floor(Date.now() / 1000);
        return { ts, sig: GetHexFromBytes(await HashUTF8('SHA-256', `${mangaSlug}_${seed}_${ts}`)) };
    }

    public override async FetchPages(chapter: Chapter): Promise<Page<PageInfo>[]> {
        const chapterURI = new URL(chapter.Identifier, this.URI);
        const eventName = crypto.randomUUID();
        const { pages, version: ver } = await FetchWindowPreloadScript<{ pageCount: number; pages: PanelPage[]; version?: number }>(new Request(chapterURI),
            `(() => {
                const pages = [];
                let dispatched = false;
                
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

                JSON.parse = new Proxy(JSON.parse, {
                    apply(target, thisArg, argArray) {
                        const result = Reflect.apply(target, thisArg, argArray);
                        console.log('JSON.parse', argArray[0], result);
                        try {
                            if (!dispatched && result?.v && result?.pages) {
                                const elements = [...document.querySelectorAll('.chapter-content [data-page-index]')];
                                pages.push(...result.pages);
                                if (result.v === 17 || elements.length === pages.length) {
                                    dispatched = true;
                                    setInterval(() => {
                                        window.dispatchEvent(new CustomEvent('${eventName}', { detail: { version: result.v, pages } }));
                                    }, 200);
                                } else {
                                    //get last page index from request
                                    const lastPageIndex = result.pages.reduce((max, page) => Math.max(max, page.i), 0);

                                    //scroll to last page to trigger lazy loading of images
                                    elements.find(el => parseInt(el.getAttribute('data-page-index')) === lastPageIndex + 1)?.scrollIntoView();
                                }
                            }
                        } catch { }
                        return result;
                    }
                });
            })();
        `, `
            new Promise(resolve => {
                window.addEventListener('${eventName}', event => resolve(event.detail), { once: true });
            });
        `);
        return pages
            .sort((self, other) => self.i - other.i)
            .map(page => new Page<PageInfo>(this, chapter, new URL(page.u, chapterURI), { ...page, Referer: chapterURI.href, v: ver }));
    }

    public override async FetchImage(page: Page<PageInfo>, priority: Priority, signal: AbortSignal): Promise<Blob> {
        const { k, m, c, v, x, n } = page.Parameters;
        const encrypted = new Uint8Array(await (await Common.FetchImageAjax.call(this, page, priority, signal)).arrayBuffer());

        if (v === 17) {
            const decrypted = await DecryptAES(encrypted.subarray(8), GetBytesFromBase64(x), { name: 'AES-CTR', counter: GetBytesFromBase64(n), length: 64 });
            return Common.GetTypedData(decrypted);
        }

        // Legacy image with unscrambling. Untested.
        const maskKey = k;
        const flags = m & 0xFFFF;
        const cuts = c;
        let image = encrypted;
        if (image.length >= 16 && image[0] === 77 && image[1] === 84 && image[2] === 82 && image[3] === 53) {
            image = image.slice(8);
            const random = LCG((maskKey ^ 0xA515C3F1) >>> 0);
            const head = Math.min(4096, image.length);
            for (let index = 0; index < head; index++) {
                image[index] ^= random.next().value >>> 16 & 0xFF;
            }
            for (let index = 4096; index < image.length; index += 64) {
                image[index] ^= random.next().value >>> 16 & 0xFF;
            }
        }

        return DeScramble(new Blob([image]), async (sourceImage, ctx) => {
            const { width, height } = sourceImage;
            const quarter = Math.floor(width / 4);
            const boundaries = [0, quarter, quarter * 2, quarter * 3, width];
            if (width >= 32) {
                const pixel = (cut: number) => Math.floor((width * cut + 5000) / 10000);
                boundaries[1] = Math.max(pixel(cuts[0]), 4);
                boundaries[2] = Math.max(pixel(cuts[1]), boundaries[1] + 4);
                boundaries[3] = Math.min(Math.max(pixel(cuts[2]), boundaries[2] + 4), width - 4);
            }
            const widths = boundaries.slice(1).map((boundary, index) => boundary - boundaries[index]);
            const sourceX = [0, 0, 0, 0];
            let cursor = 0;
            for (const index of stripPermutations[(flags >>> 5) % stripPermutations.length]) {
                sourceX[index] = cursor;
                cursor += widths[index];
            }

            ctx.save();
            if (flags & 16) {
                ctx.translate(0, height);
                ctx.scale(1, -1);
            }
            for (let index = 0; index < 4; index++) {
                const flip = (flags & 1 << index) !== 0;
                ctx.save();
                ctx.translate(boundaries[index] + (flip ? widths[index] : 0), 0);
                ctx.scale(flip ? -1 : 1, 1);
                ctx.drawImage(sourceImage, sourceX[index], 0, widths[index], height, 0, 0, widths[index], height);
                ctx.restore();
            }
            ctx.restore();
        });
    }
}