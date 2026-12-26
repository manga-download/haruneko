import { Tags } from '../Tags';
import { DecoratableMangaScraper } from '../providers/MangaPlugin';
import icon from './Rawkuma.webp';
import * as Common from './decorators/Common';

@Common.MangaCSS(/^{origin}\/series\/[^/]+$/, 'div.mangaDetailIdentity h1')
@Common.MangasMultiPageCSS('a.v17LatestTitle', Common.PatternLinkGenerator('/library?page={page}'))
@Common.ChaptersSinglePageCSS('a.chapterMainLink')
@Common.PagesSinglePageCSS('img.readerPage')
@Common.ImageAjax()

export default class extends DecoratableMangaScraper {

    public constructor() {
        super('rawkuma', 'Rawkuma', 'https://rawkuma.net', Tags.Media.Manga, Tags.Language.Japanese, Tags.Source.Aggregator);
    }

    public override get Icon() {
        return icon;
    }
}