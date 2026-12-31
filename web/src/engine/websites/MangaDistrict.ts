import { Tags } from '../Tags';
import icon from './MangaDistrict.webp';
import { DecoratableMangaScraper } from '../providers/MangaPlugin';
import * as Madara from './decorators/WordPressMadara';
import * as Common from './decorators/Common';

@Madara.MangaCSS(/^{origin}\/series\/[^/]+\/$/, 'ol.breadcrumb li:last-of-type a')
@Common.MangasMultiPageCSS('div.mdap-card', Common.PatternLinkGenerator('/series/page/{page}/'), 0, element => ({
    id: JSON.stringify({ post: element.dataset.postId, slug: element.querySelector<HTMLAnchorElement>('.post-title a').pathname }),
    title: element.querySelector<HTMLAnchorElement>('.post-title a').textContent.trim()
}))
@Madara.ChaptersSinglePageAJAXv2()
@Common.PagesSinglePageCSS<HTMLImageElement>('div.page-break > img', image => image.dataset.wpfcOriginalSrc || image.dataset.src ||image.src)
@Common.ImageAjax()
export default class extends DecoratableMangaScraper {

    public constructor() {
        super('mangadistrict', 'MangaDistrict', 'https://mangadistrict.com', Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Media.Manga, Tags.Language.English, Tags.Rating.Pornographic, Tags.Source.Aggregator);
    }

    public override get Icon() {
        return icon;
    }
}