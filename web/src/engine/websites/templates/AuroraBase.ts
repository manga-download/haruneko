import { Chapter, DecoratableMangaScraper, Manga, Page, type MangaPlugin } from '../../providers/MangaPlugin';
import { FetchJSON, FetchNextJS, FetchWindowScript } from '../../platform/FetchProvider';
import { GetBytesFromBase64, GetBytesFromURLBase64, GetUTF8FromBytes } from '../../BufferEncoder';
import * as Common from '../decorators/Common';
import type { Priority } from '../../taskpool/DeferredTask';
import { XOR } from '../../Crypto';
import { AddAntiScrapingDetection, FetchRedirection } from '../../platform/AntiScrapingDetection';

type HydratedMangas = {
    series: {
        slug: string;
        title: string;
    }[];
};

type HydratedManga = {
    chapters: {
        number: string;
    }[];
};

type HydratedPages = {
    pages: {
        url: string;
    }[];
};

type PageData = {
    cryptedUrl: string | undefined;
};

const cfTurnstileTokenName = crypto.randomUUID();

export function AddAuroraAntiScraping(regex: RegExp, sitekey: string) {
    AddAntiScrapingDetection(async (invoke) => {
        const result = await invoke<FetchRedirection>(`
            new Promise(async (resolve, reject) => {
                try {
                    document.head.innerHTML = '';
                    document.body.innerHTML = '';

                    const chapterToken = window.localStorage.getItem('${cfTurnstileTokenName}');
                    if (chapterToken) {
                        window.localStorage.removeItem('${cfTurnstileTokenName}');
                        return resolve(${FetchRedirection.None});
                    }

                    const script = document.createElement('script');
                    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
                    script.onerror = reject;
                    script.onload = () => {
                        document.body.innerHTML = '<div id="cf-turnstile" style="display: grid; height: 100vh; place-items: center;"></div>';
                        window.turnstile.render('#cf-turnstile', {
                            action: 'gate',
                            'sitekey': '${sitekey}',
                            'callback': async (token) => {
                                window.localStorage.setItem('${cfTurnstileTokenName}', token);
                                const response = await fetch('/api/gate/start', {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({
                                        returnTo: location.pathname,
                                        captchaToken: token,
                                    })
                                });
            
                                const data = await response.json(); // Fixed: make sure data is defined
        
                                // Wait 10 seconds
                                document.body.innerHTML = '<div style="display: grid; height: 100vh; place-items: center;">Por favor, espere 10 segundos. NÃO FECHEM A JANELA...</div>';
                                await new Promise(resolve => setTimeout(resolve, 10000));
                                await fetch('/gate/callback?token=' + data.data.token);
                                resolve(${FetchRedirection.Automatic});

                                setTimeout(() => window.location.reload(), 750);
                            },
                            'before-interactive-callback': () => resolve(2)
                        });
                    };
                    document.head.appendChild(script);
                } catch (error) {
                    reject(error);
                }
            });
        `);
        return result;
    }, regex);
}

@Common.MangaCSS(/^{origin}\/manga\/[^/]+$/, 'meta[property="og:title"]')
export class AuroraBase extends DecoratableMangaScraper {

    public override async Initialize(): Promise<void> {
        return FetchWindowScript(new Request(this.URI), `window.cookieStore.set('mnx_adulto', '1')`);
    }

    public override async FetchMangas(provider: MangaPlugin): Promise<Manga[]> {
        const { series } = await FetchNextJS<HydratedMangas>(new Request(new URL('/catalogo', this.URI)), data => 'series' in data);
        return series.map(({ slug, title }) => new Manga(this, provider, `/manga/${slug}`, title));
    }

    public override async FetchChapters(manga: Manga): Promise<Chapter[]> {
        const { chapters } = await FetchNextJS<HydratedManga>(new Request(new URL(manga.Identifier, this.URI)), data => 'chapters' in data);
        return chapters.map(({ number }) => new Chapter(this, manga, `${manga.Identifier}/${number}`, `Capítulo ${number}`));
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]> {
        let data = await this.FetchChapterData(chapter);
        if (!data?.pages) {
            await this.UnlockChapter(chapter);
            data = await this.FetchChapterData(chapter);
        }
        return data.pages.map(({ url }) => new Page<PageData>(this, chapter, new URL( url.startsWith('http') ? url : 'about:blank'), {
            cryptedUrl: !url.startsWith('http') ? url : undefined,
            Referer: this.URI.href
        }));
    }

    private async FetchChapterData(chapter: Chapter): Promise<HydratedPages> {
        const chapterURL = new URL(chapter.Identifier, this.URI);
        return FetchNextJS<HydratedPages>(new Request(chapterURL), data => 'pages' in data);
    }

    private async UnlockChapter(chapter: Chapter) {
        return FetchWindowScript(new Request(new URL(chapter.Identifier, this.URI)), ``);
    }

    public override async FetchImage(page: Page<PageData>, priority: Priority, signal: AbortSignal): Promise<Blob> {
        const { cryptedUrl } = page.Parameters;
        if (cryptedUrl) {
            const decoded = GetBytesFromURLBase64(cryptedUrl);

            // Get XOR KEY
            const [v, e] = this.GetParamsFromPayload(cryptedUrl);
            const [, , mangaSlug, chapterNumber] = page.Parent.Identifier.split('/');

            const { k } = await FetchJSON<{ k: string }>(new Request(new URL(`./api/atfield/key?v=${v}&e=${e}&w=${mangaSlug}&n=${chapterNumber}&c=${page.Parent.Identifier}`, this.URI), {
                headers: {
                    'X-Requested-With': 'XMLHttpRequest',
                    'Referer': new URL(page.Parent.Identifier, this.URI).href,
                    'Sec-Fetch-Dest': 'empty',
                    'Sec-Fetch-Mode': 'cors',
                    'Sec-Fetch-Site': 'same-origin',
                }
            }));
            const keyData = GetBytesFromBase64(k);

            const seed = decoded.subarray(5, 13);
            const xoredData = decoded.subarray(13);

            const xorKey = await this.ComputeKey(keyData, seed, xoredData.length);
            page.Link.href = GetUTF8FromBytes(XOR(xoredData, xorKey));
        }
        return Common.FetchImageAjax.call(this, page, priority, signal, true);
    }

    private GetParamsFromPayload(value: string): [number, number] {
        const bytes = GetBytesFromURLBase64(value);
        const v = bytes[0];
        const dataView = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const e = dataView.getInt32(1, false); // false = big-endian
        return [v, e];
    }

    private async ComputeKey(keyMaterial: Uint8Array, seed: Uint8Array, length: number): Promise<Uint8Array> {
        const cryptoKey = await crypto.subtle.importKey('raw', keyMaterial.slice(), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);

        const outputBuffer = new Uint8Array(length);
        let offset = 0;
        let counter = 0;

        while (offset < length) {
            const counterBuffer = new Uint8Array(seed.length + 1);
            counterBuffer.set(seed, 0);
            counterBuffer[seed.length] = counter & 255;

            const hmacDigest = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, counterBuffer));

            const bytesToCopy = Math.min(hmacDigest.length, length - offset);
            outputBuffer.set(hmacDigest.subarray(0, bytesToCopy), offset);

            offset += bytesToCopy;
            counter++;
        }
        return outputBuffer;
    }

}