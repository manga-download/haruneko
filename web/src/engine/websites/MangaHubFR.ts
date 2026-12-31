import { Tags } from '../Tags';
import icon from './MangaHubFR.webp';
import { DecoratableMangaScraper } from '../providers/MangaPlugin';
import * as Madara from './decorators/WordPressMadara';
import * as Common from './decorators/Common';
import { AddAntiScrapingDetection, FetchRedirection } from '../platform/AntiScrapingDetection';

AddAntiScrapingDetection(async invoke => invoke(`
    new Promise((resolve, reject) => {

        if(!window.mhOnTurnstileSuccess) {
            return resolve(${FetchRedirection.None});
        }

        document.head.innerHTML = '';
        document.body.innerHTML = '<div id="cf-turnstile" style="display: grid; height: 100vh; place-items: center;"></div>';
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.onerror = reject;
        script.onload = () => window.turnstile.render('#cf-turnstile', {
            'sitekey': '0x4AAAAAAGscx9D4lX3ZolAm',
            'callback': token => {
                resolve(${FetchRedirection.Automatic});
                mhOnTurnstileSuccess(token);
            },
            'before-interactive-callback': () => resolve(${FetchRedirection.Interactive}),
        });
        document.head.appendChild(script);
    });
`), /^https:\/\/mangahub\.fr\/[^/]+\/[^/]+/);

@Madara.MangaCSS(/^{origin}\/manga\/[^/]+\/$/, 'meta[property="og:title"]:not([content*="MANGAHUB"])')
@Madara.MangasMultiPageAJAX()
@Madara.ChaptersSinglePageAJAXv2()
@Common.PagesSinglePageJS(`[...document.querySelectorAll('div.page-break > img')].map(img=> img.src)`)
@Common.ImageAjax()
export default class extends DecoratableMangaScraper {

    public constructor() {
        super('mangahubfr', 'MangaHubFR', 'https://mangahub.fr', Tags.Media.Manhwa, Tags.Media.Manga, Tags.Media.Manhua, Tags.Language.French, Tags.Source.Aggregator);
    }

    public override get Icon() {
        return icon;
    }
}