import { Tags } from '../Tags';
import icon from './MangaBahcesi.webp';
import { type Chapter, DecoratableMangaScraper, Page } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import { FetchWindowPreloadScript } from '../platform/FetchProvider';
import type { Priority } from '../taskpool/DeferredTask';
import { DecryptAES } from '../Crypto';
import { GetBytesFromBase64 } from '../BufferEncoder';

type APIPages = {
    keyBase64: string;
    pages: {
        url: string;
    }[];
};

type PageKey = {
    key: string;
};

@Common.MangaCSS(/^{origin}\/Tr\/Manga\/[^/]+\/$/, 'ul.breadcrumb li:last-of-type')
@Common.MangasMultiPageCSS('div.products div.zaman a', Common.PatternLinkGenerator('/Tr/Mangalar?page={page}'), 0, Common.AnchorInfoExtractor(true))
@Common.ChaptersSinglePageCSS<HTMLAnchorElement>('div.plylist-single-content > a')
export default class extends DecoratableMangaScraper {

    public constructor() {
        super('mangaship', 'Manga Bahçesi', 'https://mangabahcesi.com', Tags.Language.Turkish, Tags.Media.Manga, Tags.Media.Manhua, Tags.Media.Manhwa, Tags.Source.Aggregator);
    }

    public override get Icon() {
        return icon;
    }

    public override async FetchPages(chapter: Chapter): Promise<Page<PageKey>[]> {
        const eventName = crypto.randomUUID();
        const { pages, keyBase64 } = await FetchWindowPreloadScript<APIPages>(new Request(new URL(chapter.Identifier, this.URI)), `
            (() => {
                Response.prototype.json = new Proxy(Response.prototype.json, {
                    async apply(target, thisArg, args) {
                        const result = await Reflect.apply(target, thisArg, args);
                        if (result?.keyBase64 && Array.isArray(result.pages)) {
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
        return pages.map(({ url }) => new Page<PageKey>(this, chapter, new URL(url, this.URI), { Referer: this.URI.href, key: keyBase64 }));
    }

    public override async FetchImage(page: Page<PageKey>, priority: Priority, signal: AbortSignal): Promise<Blob> {
        const blob = await Common.FetchImageAjax.call(this, page, priority, signal);
        const headerlength = 37;
        const buffer = new Uint8Array(await blob.arrayBuffer());
        return Common.GetTypedData(await DecryptAES(buffer.subarray(headerlength), GetBytesFromBase64(page.Parameters.key),
            { name: 'AES-GCM', iv: buffer.subarray(25, headerlength), additionalData: buffer.subarray(0, headerlength), tagLength: 128 }));
    }
}