import { Tags } from '../Tags';
import icon from './Mgkomik.webp';
import { DecoratableMangaScraper } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';

@Common.MangaCSS(/^{origin}\/komik\/[^/]+\/$/, 'h1.d-title')
@Common.MangasMultiPageCSS('h3.card-title a', Common.PatternLinkGenerator('/search/?page={page}'))
@Common.ChaptersSinglePageCSS<HTMLAnchorElement>('ul#chList li a', undefined, anchor => ({
    id: anchor.pathname,
    title: anchor.querySelector('.ch-name').textContent.trim()
}))
@Common.PagesSinglePageCSS('figure.rd-page img')
@Common.ImageAjax()
export default class extends DecoratableMangaScraper {

    public constructor() {
        super('mgkomik', 'MGKOMIK', 'https://one.mgkomik.to', Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Language.Indonesian, Tags.Source.Aggregator);
    }

    public override get Icon() {
        return icon;
    }
}