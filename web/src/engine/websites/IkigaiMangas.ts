import { Tags } from '../Tags';
import icon from './IkigaiMangas.webp';
import { FetchWindowScript } from '../platform/FetchProvider';
import { AddAntiScrapingDetection, FetchRedirection } from '../platform/AntiScrapingDetection';
import { type Chapter, DecoratableMangaScraper, Page } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';

AddAntiScrapingDetection(async invoke => {
    const result = await invoke<FetchRedirection>(`
        new Promise(async (resolve, reject) => {
            try {
                const script = document.querySelector('script[type="qwik/json"]');
                const state = JSON.parse(script.textContent);
                const resolveRef = ref => {
                    const index = parseInt(ref, 36);
                    return state.objs[index];
                };
                const reader = state.objs.find(obj => obj && typeof obj === 'object' && 'chapter' in obj && 'pt' in obj);
                const chapter = resolveRef(reader.chapter);
                const chapterId = resolveRef(chapter.id);
                const token = resolveRef(reader.pt);

                const fetchPages = async () => {
                    const response = await fetch('/rv/p/?c=' + encodeURIComponent(chapterId), {
                        cache: 'no-store',
                        headers: { 'x-rv': token }
                    });
                    if (!response.ok) throw new Error('Ikigai page verification failed: HTTP ' + response.status);
                    const { pages } = await response.json();
                    if (pages !== null && !Array.isArray(pages)) throw new Error('Invalid Ikigai page verification response');
                    return pages;
                };

                if (await fetchPages() !== null) return resolve(${FetchRedirection.None});

                let reloadScheduled = false;
                Response.prototype.json = new Proxy(Response.prototype.json, {
                    apply(target, response, args) {
                        const result = Reflect.apply(target, response, args);
                        if (new URL(response.url, window.location.href).pathname !== '/rv/p/') return result;
                        return result.then(data => {
                            if (data.pages !== null && !reloadScheduled) {
                                reloadScheduled = true;
                                setTimeout(() => window.location.reload(), 500);
                                resolve(${FetchRedirection.Automatic});
                            }
                            return data;
                        });
                    }
                });

                const button = document.querySelector('section[aria-label="Resto del capítulo"] button');
                button?.click();
                button?.scrollIntoView({ behavior: 'smooth', block: 'center' });

                resolve(${FetchRedirection.Interactive});
            } catch (error) {
                reject(error);
            }
        });
    `);
    return result;
}, /^https:\/\/visualikigai\.cmpunjabrashancard\.pk\/capitulo\/\d+/);

// TODO: Add Novel support

@Common.MangaCSS<HTMLImageElement>(/^{origin}\/series\/[^/]+\/$/, 'article figure > img', (img, uri) => ({ id: uri.pathname, title: img.alt.trim() }))
@Common.MangasMultiPageCSS<HTMLAnchorElement>('section ul.grid li > a', Common.PatternLinkGenerator('/series/?pagina={page}'), 0, anchor => ({
    id: anchor.pathname,
    title: anchor.querySelector<HTMLHeadingElement>('h3.font-semibold').innerText.trim()
}))
@Common.ChaptersMultiPageCSS<HTMLAnchorElement>('ul li.w-full a', Common.PatternLinkGenerator('{id}?pagina={page}'), 0, anchor => ({
    id: anchor.pathname,
    title: anchor.querySelector<HTMLHeadingElement>('h3.card-title').innerText.trim()
}))
@Common.ImageElement(true)
export default class extends DecoratableMangaScraper {

    public constructor() {
        super('ikigaimangas', 'Ikigai Mangas', 'https://visualikigai.cmpunjabrashancard.pk', Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Language.Spanish, Tags.Source.Aggregator, Tags.Accessibility.DomainRotation);
    }

    public override get Icon() {
        return icon;
    }

    public override async Initialize(): Promise<void> {
        /*
        this.URI.href = await FetchWindowScript(new Request('https://ikigaimangas.com'), `new Promise(resolve => {
            window.open = (url, target) => resolve(url);
            document.querySelectorAll('div[' + CSS.escape('on:click') + ']').forEach(div => div.click());
        })`, 0);
        */
        this.URI.href = await FetchWindowScript(new Request('https://visualikigai.com'), `window.cookieStore.set('nsfw-mode', 'true'); window.location.origin;`, 0);
        console.log(`Assigned URL '${this.URI}' to ${this.Title}`);
    }

    public async FetchPages(chapter: Chapter): Promise<Page[]> {
        const pages = await FetchWindowScript<string[]>(new Request(new URL(chapter.Identifier, this.URI)), `
            [...document.querySelectorAll('div[' + CSS.escape('q:key') + '] img.w-full[onload][onerror]:not([src*="bannerikigai"])')].map(img => img.src)
        `, 0);
        return pages.map(src => new Page(this, chapter, new URL(src), { Referer: `${this.URI.origin}/` }));
    }
}