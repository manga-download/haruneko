import { Tags } from '../Tags';
import icon from './LxHentai.webp';
import { type Chapter, DecoratableMangaScraper, Page } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import { Fetch, FetchWindowScript, FetchWindowPreloadScript } from '../platform/FetchProvider';
import type { Priority } from '../taskpool/DeferredTask';
import { GetTypedData } from './decorators/Common';
import { AddAntiScrapingDetection } from '../platform/AntiScrapingDetection';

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
                debugger;
                const response = await fetch("/get_token?kid=" + window.__lxMfkid, {
                    method: turnstile ? "POST" : "GET",
                    "credentials": "include",
                    "headers": {
                        "Content-Type": "application/json",
                        "X-CSRF-TOKEN": document.querySelector('meta[name="action_token"]').content.trim()
                    },
                    body: turnstile ? JSON.stringify({ "cf-turnstile-response": turnstile }) : undefined,
                    "mode": "cors"
                });
                const data = await response.json();

                return data?.action_token;

            } catch (error) {
                console.error("Token fetch failed:", error);
            }        
        }

        function hookTurnstile() {
            if (window.turnstile && !window.turnstile.__hooked) {
                window.turnstile.__hooked = true;
                const originalRender = window.turnstile.render;
            
                window.turnstile.render = function(container, options) {
                    if (options) {
                        const originalCallback = options.callback;
                        options.callback = async function(token) {
                            const unlocktoken = await getToKen(token);
                            try { window.Livewire.emit('lxViewerImagesUnlock', String(unlocktoken)); } catch (e) {};
                            setTimeout(() => window.location.reload(), 500);
                            return resolve(1); //Automatic
                        };

                        const originalBeforeInteractive = options['before-interactive-callback'] || options.beforeInteractive;
                        options['before-interactive-callback'] = function() {
                            if (typeof originalBeforeInteractive === 'function') {
                                originalBeforeInteractive();
                            }
                            return resolve(2); //Manual
                        };
                    }
                
                    return originalRender.apply(this, arguments);
                };
                return true;
            }
            return false;
        }

        if (await getToKen()) return resolve(0); //No Turnstile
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
        const { images, action_token } = await FetchWindowPreloadScript<PagesData>(new Request(new URL(chapter.Identifier, this.URI)),` 
            (() => {
                let action_token = undefined;
                let images = undefined;
                window.skipAdblockCheck = true;

                JSON.parse = new Proxy(JSON.parse, {
                    apply(target, thisArg, argArray) {
                        const result = Reflect.apply(target, thisArg, argArray);
                        try{
                            if (result?.u && result?.f){
                                images = result.u;
                            }
                        } catch {}
                        return result;
                    }
                });

                const nativeJson = Response.prototype.json;
                Response.prototype.json = async function () {
                    const data = await nativeJson.call(this);
                    if (data?.action_token ) {
                        action_token = data.action_token;
                        window.dispatchEvent(new CustomEvent('adblockCheckCompleted', { detail : { actionToken: action_token}}));
                    }
                    return data;
                };

                setInterval(() => { 
                    if (action_token && images) {
                        window.dispatchEvent(new CustomEvent('${eventName}', { detail: { images, action_token } }));
                    }
                }, 250);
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