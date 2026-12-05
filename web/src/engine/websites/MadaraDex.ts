import { Tags } from '../Tags';
import icon from './MadaraDex.webp';
import { type Chapter, DecoratableMangaScraper, Page } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import { Fetch, FetchCSS, FetchJSON, FetchWindowScript } from '../platform/FetchProvider';
import type { Priority } from '../taskpool/DeferredTask';
import { AddAntiScrapingDetection, FetchRedirection } from '../platform/AntiScrapingDetection';
import { GetBytesFromUTF8, GetURLBase64FromBytes } from '../BufferEncoder';

type AccessResult = {
    success: boolean;
    data: {
        challenge?: string;
        grant?: string;
        expireAt?: number;
        pages?: Array<Array<string>>;
    };
};

class DRMProvider {
    public async GenerateChapterKeys() {
        const keyPair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
        return {
            publicKey: GetURLBase64FromBytes(new Uint8Array(await crypto.subtle.exportKey('spki', keyPair.publicKey))),
            privatekey: keyPair.privateKey
        };
    }
}

AddAntiScrapingDetection(async invoke => invoke(`
    new Promise(async (resolve, reject) => {

        function base64UrlDecode(base64url) {
          let base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  
          while (base64.length % 4) {
            base64 += '=';
          }
          return atob(base64);
        }

        async function request(claim, pubKey, challenge = '', token = '') {
            const { refreshUrl } = window.mdxImageProtection;
            const response = await fetch('/mdx-reader-access/', {
                credentials: 'include',
                method: 'POST',
                body: new URLSearchParams({ 
                    chapter_claim: claim,
                    reader_public_key: pubKey,
                    chapter_challenge: challenge,
                    'cf-turnstile-response': token, 
                    manual_verification: '0' }),
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'
                }
            })
            const data = await response.json();
            return data;
        }


        function RenderCaptcha(sitekey, challenge, claim) {
            document.head.replaceChildren();
            document.body.innerHTML = '<div id="cf-turnstile" style="display: grid; height: 100vh; place-items: center;"></div>';
            const script = document.createElement('script');
            script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
            script.onerror = reject;
            script.onload = () => window.turnstile.render('#cf-turnstile', {
                action: 'mdx_image_access',
                sitekey: '0x4AAAAAAGNLR_CpM-A7cc8i',
                cData: challenge,
                callback: async token => {
                    debugger;
                    await request(claim, challenge, token);
                    resolve(1);
                    setTimeout(() => window.location.reload(), 500);
                },
                'before-interactive-callback': () => resolve(2),
            });
            document.head.appendChild(script);
        }

        document.head.replaceChildren();
        if (window.location.hash.startsWith('claim|')) {
            const [ , claim, pubKey] = window.location.hash.split('|');



            RenderCaptcha(window.mdxImageProtection.sitekey, challenge, ;

            document.body.innerHTML = window.location.hash;
            return resolve(${FetchRedirection.None});
        }



    });

`), /^https:\/\/madaradex\.org\/title\/[^/]+\/[^/]+/);

@Common.MangaCSS(/^{origin}\/title\/[^/]+\/$/, 'meta[property="og:title"]')
@Common.MangasMultiPageCSS('article div.mdxr-card-copy h3 a', Common.PatternLinkGenerator('/all/?mdxr_page={page}'))
@Common.ChaptersMultiPageCSS<HTMLAnchorElement>('li.wp-manga-chapter a', Common.PatternLinkGenerator('{id}?mdxr_chapter_page={page}'), 0, anchor => ({
    id: anchor.pathname,
    title: anchor.querySelector('span.mdxr-chapter-name').textContent.trim(),
}))

export default class extends DecoratableMangaScraper {

    private readonly drmProvider = new DRMProvider();

    public constructor() {
        super('madaradex', 'MadaraDex', 'https://madaradex.org', Tags.Media.Manhwa, Tags.Language.English, Tags.Rating.Pornographic, Tags.Source.Aggregator);
    }

    public override get Icon() {
        return icon;
    }

    public override Initialize(): Promise<void> {
        return FetchWindowScript(new Request(this.URI), `cookieStore.set('mdxr_age_v1', '1')`);
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]> {
        const { publicKey, privatekey } = await this.drmProvider.GenerateChapterKeys();

        const chapterUrl = new URL(chapter.Identifier, this.URI);
        const claimsElements = await FetchCSS(new Request(chapterUrl), 'img[data-mdx-chapter-claim]');
        const claims = [...new Set([...claimsElements].map(img => img.getAttribute('data-mdx-chapter-claim')))];
        if (claims.length > 1) throw new Error('more than one claim');

        const { data: { challenge, grant, expireAt, pages } } = await FetchWindowScript<AccessResult>(new Request(chapterUrl), `
            new Promise(async (resolve, reject) => {
                try {
                    const response = await fetch('/mdx-reader-access/', {
                        method: 'POST', mode: 'same-origin', credentials: 'same-origin', redirect: 'error',
                        cache: 'no-store',
                        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
                        body: new URLSearchParams({
                            chapter_claim: '${claims[0]}',
                            reader_public_key: '${publicKey}',
                            chapter_challenge: '',
                            'cf-turnstile-response': '',
                            manual_verification: '0',
                        }).toString()
                    });
                    const result = await response.json();
                    resolve(result);
                } catch (error) {
                    reject(error);
                }
            });
        `);

        if (pages) return [];// TODO : HANDLE PAGES

        chapterUrl.hash = `chal|${challenge}`;




        //const images = await FetchWindowScript<string[]>(new Request(new URL(chapter.Identifier, this.URI)), `[...document.querySelectorAll('div.page-break img')].map(img => img.dataset.mdxProtectedSrc ?? img.src);`);
        //return images.map(src => new Page(this, chapter, new URL(src), { Referer: this.URI.href }));
    }

    public override async FetchImage(page: Page, priority: Priority, signal: AbortSignal): Promise<Blob> {
        return this.imageTaskPool.Add(async () => {
            const response = await Fetch(new Request(page.Link, {
                credentials: 'include',
                signal, headers: {
                    Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
                    Referer: page.Parameters.Referer,
                    'Sec-Fetch-Dest': 'image',
                    'Sec-Fetch-Mode': 'no-cors',
                    'Sec-Fetch-Site': 'same-site',
                }
            }));
            return response.blob();
        }, priority, signal);
    };
}