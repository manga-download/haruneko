import { Tags } from '../Tags';
import icon from './KomikIndoId.webp';
import { DecoratableMangaScraper } from '../providers/MangaPlugin';
import * as MangaStream from './decorators/WordPressMangaStream';
import * as Common from './decorators/Common';

@MangaStream.MangaCSS(/^{origin}\/komik\/[^/]+\/$/, 'div.ks-crumbs span')
@Common.MangasMultiPageCSS('article.k3-card h3 a[itemprop="url"]', Common.PatternLinkGenerator('/komik-terbaru/page/{page}/'))
@Common.ChaptersSinglePageCSS<HTMLAnchorElement>('div#chapter_list span.lchx a', undefined, Common.AnchorInfoExtractor(false, ':not(chapter)'))

@MangaStream.PagesSinglePageCSS([], 'div.chapter-area div.chapter-image div#chimg-auh img[src]:not([src=""])')
@Common.ImageAjax()
export default class extends DecoratableMangaScraper {

    public constructor() {
        super('komikindoid', 'KomikIndoId', 'https://s1.komikindo.ceo', Tags.Media.Manga, Tags.Language.Indonesian, Tags.Source.Aggregator, Tags.Accessibility.RegionLocked, Tags.Accessibility.DomainRotation);
    }

    public override get Icon() {
        return icon;
    }
}