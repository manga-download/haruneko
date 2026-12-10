import { Tags } from '../Tags';
import icon from './PortalYaoi.webp';
import type { Chapter } from '../providers/MangaPlugin';
import { DecoratableMangaScraper, Page } from '../providers/MangaPlugin';
import * as Madara from './decorators/WordPressMadara';
import * as Common from './decorators/Common';
import { FetchWindowPreloadScript } from '../platform/FetchProvider';

@Madara.MangaCSS(/^{origin}\/manga\/[^/]+\/$/, 'meta[property="og:title"]')
@Madara.MangasMultiPageCSS('div.manga-item h3.manga-title a', 0, '/manga/page/{page}/')
@Madara.ChaptersSinglePageAJAXv2('li.c-manga-chapter a')
@Common.ImageAjax()
export default class extends DecoratableMangaScraper {

    public constructor() {
        super('portalyaoi', 'Portal Yaoi', 'https://portalyaoi.com', Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Language.Portuguese, Tags.Rating.Pornographic, Tags.Source.Scanlator);
    }

    public override get Icon() {
        return icon;
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]> {
        const images = await FetchWindowPreloadScript<string[]>(new Request(new URL(chapter.Identifier, this.URI)), `
            (() => {
                function conceal(obj, key, intercept) {
                    function toString() {
                        return 'function ' + this.name + '() { [native code] }';
                    }
                    Object.defineProperty(toString, 'toString', {value: toString,writable: false,enumerable: false});
                    Object.defineProperty(toString, 'prototype', {value: undefined,writable: false,enumerable: false,});
                    obj[key] = new Proxy(obj[key], {
                        get(target, key, receiver) {
                            return key === 'toString' ? toString : Reflect.get(target, key);
                        },
                        apply: intercept,
                    });
                }

                // DISABLE ANTI ADBLOCK DEFENSES

                conceal(window, 'fetch', (target, thisArg, args) => {
                    const [resource, config] = args;
                    const url = typeof resource === 'string' ? resource : resource.url;
                    if (url.match(/googlesyndication|doubleclick/)) {
                        return Promise.resolve(new Response(null, { status: 200 }));
                    }
                    return Reflect.apply(target, thisArg, args);
                });

                conceal(Node.prototype, 'appendChild', (target, thisArg, args) => {
                    const [node] = args;
                    if (node.nodeName === 'SCRIPT' && node.src.match('googlesyndication|doubleclick')) {
                        node.type = 'text/plain';
                        node.src = '';
                    }
                    return Reflect.apply(target, thisArg, args);
                });

                Object.defineProperty(window, 'lbl_adblock_detected', {
                    get: () => false,
                    set: (value) => {},
                    configurable : true
                });

            })();
        `, `
            new Promise((resolve, reject) => {
	            try {
		            const interval = setInterval(() => {
			            document.body.dispatchEvent(new MouseEvent('mousemove', {
				            view: window,
				            bubbles: true,
				            cancelable: true,
				            clientX: 0,
				            clientY: 0
			            }));

			            const images = [...document.querySelectorAll('.wp-manga-chapter-img')].map(img => img.dataset.pySrc ?? img.dataset.src ?? img.src);
			            if (images.every(src => src.startsWith('http'))) {
				            clearInterval(interval);
				            resolve(images);
			            }

		            }, 200);
	            } catch {};
            });

         `);
        return images.map(src => new Page(this, chapter, new URL(src, this.URI)));
    }
}