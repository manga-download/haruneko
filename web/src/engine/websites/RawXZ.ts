import { Tags } from '../Tags';
import icon from './RawXZ.webp';
import { type Chapter, DecoratableMangaScraper, type Page } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';

function CleanTitle(title: string): string {
    return title.replace(/\(Raw.*Free\)/i, '').trim();
}

@Common.MangaCSS(/^{origin}\/manga\/[^/]+\//, 'nav.breadcrumb ol li:last-of-type', (element, uri) => ({
    id: uri.pathname,
    title: CleanTitle(element.textContent)
}))
@Common.MangasMultiPageCSS<HTMLAnchorElement>('h3.manga-card-title a', Common.PatternLinkGenerator('/manga/page/{page}/'), 0, anchor => ({
    id: anchor.pathname,
    title: CleanTitle(anchor.textContent)
}))
@Common.ChaptersSinglePageCSS('a.chapter-row-link', undefined, Common.AnchorInfoExtractor(false, ':not(span.chapter-row-title)'))
@Common.ImageAjax()
export default class extends DecoratableMangaScraper {

    public constructor() {
        super('rawxz', 'RawXZ', 'https://rawxz.net', Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Media.Manga, Tags.Language.Japanese, Tags.Source.Aggregator);
    }

    public override get Icon() {
        return icon;
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]> {
        const pages = await Common.FetchPagesSinglePageCSS.call(this, chapter, 'figure.reader-page img');
        return pages.filter(page => {
            const realLink = page.Link.href.includes('img-proxy.php?url') ? decodeURIComponent(page.Link.searchParams.get('url')) : page.Link.href;
            page.Link.href = realLink;
            return !/\/wp-content\//.test(realLink);
        });
    }
}