import { Tags } from '../Tags';
import icon from './LxHentai.webp';
import { type Chapter, DecoratableMangaScraper, Page } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import { Fetch, FetchWindowPreloadScript } from '../platform/FetchProvider';
import type { Priority } from '../taskpool/DeferredTask';
import { GetTypedData } from './decorators/Common';
import { AddAntiScrapingDetection, FetchRedirection } from '../platform/AntiScrapingDetection';

type PagesData = {
    action_token: string;
    images: string[];
};

type Token = {
    Token: string;
};

AddAntiScrapingDetection(async invoke => invoke(`
    new Promise(async (resolve) => {
        'use strict';

        async function getToKen(turnstile = '') {
            try {
                while (!window.__lxMfkid) {
                    await new Promise(resolve => setTimeout(resolve, 100));
                }
                const response = await fetch("/get_token?kid=" + window.__lxMfkid, {
                    method: turnstile ? "POST" : "GET",
                    "credentials": "include",
                    "headers": {
                        "Content-Type": "application/json",
                        "X-CSRF-TOKEN": document.querySelector('meta[name="action_token"]').content.trim()
                    },
                    body: turnstile ? JSON.stringify({ "cf-turnstile-response": turnstile }) : undefined,
                });
                const data = await response.json();
                return data?.action_token;

            } catch (error) {

            }        
        }

        function hookTurnstile() {
            if (window.turnstile && !window.turnstile.__hooked) {
                window.turnstile.__hooked = true;
                const originalRender = window.turnstile.render;
            
                window.turnstile.render = function(container, options) {
                        const originalCallback = options.callback;
                        options.callback = async function(token) {
                            originalCallback.apply(this, arguments);
                            const actionToken = await getToKen(token);
                            window.dispatchEvent(new CustomEvent('adblockCheckCompleted', { detail : { actionToken }}));
                            setTimeout(() => window.location.reload(), 1500);
                            return resolve(${FetchRedirection.Automatic});
                        };

                        const originalBeforeInteractive = options['before-interactive-callback'] || options.beforeInteractive;
                        options['before-interactive-callback'] = function() {
                            if (typeof originalBeforeInteractive === 'function') {
                                originalBeforeInteractive();
                            }
                            return resolve(${FetchRedirection.Interactive});
                        };
                    return originalRender.apply(this, arguments);
                };
                return true;
            }
            return false;
        }

        if (await getToKen()) return resolve(${FetchRedirection.None});
        if (hookTurnstile()) return;

        const observer = new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                for (const node of mutation.addedNodes) {
                    if (node.tagName === 'SCRIPT' && node.src && node.src.includes('turnstile')) {
                        node.addEventListener('load', () => {
                            if (hookTurnstile()) {
                                observer.disconnect();
                            }
                        });
                    }
                }
            }
        
            if (window.turnstile && hookTurnstile()) {
                observer.disconnect();
            }
        });

        observer.observe(document.documentElement, {
            childList: true,
            subtree: true
        });

        const interval = setInterval(() => {
            if (hookTurnstile()) {
                clearInterval(interval);
                observer.disconnect();
            }
        }, 50);
    });

`), /^https:\/\/lxmanga\.top\/truyen\/[^/]+\/chapter/);

@Common.MangaCSS(/^{origin}\/truyen\/[^/]+/, 'ol li div.flex.items-center span')
@Common.MangasMultiPageCSS('div.w-full.relative div.p-2.w-full.truncate a.text-ellipsis', Common.PatternLinkGenerator('/danh-sach?page={page}'), 300)
@Common.ChaptersSinglePageCSS<HTMLAnchorElement>('div.justify-between ul.overflow-y-auto a', undefined, anchor => ({
    id: anchor.pathname,
    title: anchor.querySelector('span.text-ellipsis').textContent.trim()
}))
export default class extends DecoratableMangaScraper {

    public constructor() {
        super('lxhentai', `LxHentai (Hentai LXX)`, 'https://lxmanga.top', Tags.Language.Vietnamese, Tags.Media.Manga, Tags.Rating.Pornographic, Tags.Source.Aggregator);
    }

    public override get Icon() {
        return icon;
    }

    public override async FetchPages(chapter: Chapter): Promise<Page<Token>[]> {
        const eventName = crypto.randomUUID();
        const { images, action_token } = await FetchWindowPreloadScript<PagesData>(new Request(new URL(chapter.Identifier, this.URI)), ` 
            (() => {
                let initialToken = undefined;
                const images = [];
                //indexedDB.deleteDatabase('__lxImgCache');

                JSON.parse = new Proxy(JSON.parse, {
                    apply(target, thisArg, argArray) {
                        const result = Reflect.apply(target, thisArg, argArray);
                        try{
                            if (result?.u && result?.f){
                                const {u, k} = result;
                                const filteredPics = typeof k === "number" && k >= 0 && k <= u.length ? u.slice(0, k) : u;
                                images.push(...filteredPics); //push current images to list
                                if (!result.n) { // if there are no more chunk to gather, lets go
                                    setInterval(() => {
                                        window.dispatchEvent(new CustomEvent('${eventName}', { detail: { images, action_token: initialToken } }));
                                    }, 200);
                                }
                            }
                        } catch {}
                        return result;
                    }
                });

                const nativeJson = Response.prototype.json;
                Response.prototype.json = async function () {
                    const data = await nativeJson.call(this);
                    if (data?.action_token ) {
                        initialToken = data.action_token;
                        window.dispatchEvent(new CustomEvent('adblockCheckCompleted', { detail : { actionToken: initialToken}}));
                    }
                    return data;
                };

            })();
        `, `
            new Promise(resolve => {
                window.addEventListener('${eventName}', event => resolve(event.detail), { once: true });
            });
        `, 0, 30_000);

        return images.map(image => new Page<Token>(this, chapter, new URL(image), { Token: action_token }));
    }

    public override async FetchImage(page: Page<Token>, priority: Priority, signal: AbortSignal): Promise<Blob> {
        return this.imageTaskPool.Add(async () => {
            const response = await Fetch(new Request(page.Link, {
                headers: {
                    Referer: this.URI.href,
                    Origin: this.URI.origin,
                    Token: page.Parameters.Token
                }
            }));
            return GetTypedData(await response.arrayBuffer());
        }, priority, signal);
    }
}