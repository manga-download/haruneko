import { Tags } from '../Tags';
import icon from './TempleScan.webp';
import { Chapter, DecoratableMangaScraper, type Manga, Page } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import { FetchJSON, FetchNextJS } from '../platform/FetchProvider';

type HydratedChapters = {
    chapters: {
        name: string;
        slug: string;
    }[];
};

type APIPages = {
    images: string[];
};

@Common.MangaCSS<HTMLMetaElement>(/^{origin}\/comic\/[^/]+$/, 'meta[name="twitter:title"]')
@Common.MangasMultiPageCSS<HTMLAnchorElement>('div.grid article a[data-catalog-card]', Common.PatternLinkGenerator('/comics?page={page}'), 0, anchor => ({
    id: anchor.pathname,
    title: anchor.querySelector<HTMLHeadingElement>('h3')?.textContent.trim()
}))
@Common.ImageAjax(true)
export default class extends DecoratableMangaScraper {

    private readonly apiURL = `${this.URI.origin}/api/`;

    public constructor() {
        super('templescan', 'TempleScan', 'https://templecomic.com', Tags.Media.Manga, Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Language.English, Tags.Source.Scanlator);
    }

    public override get Icon() {
        return icon;
    }

    public override async FetchChapters(manga: Manga): Promise<Chapter[]> {
        const { chapters } = await FetchNextJS<HydratedChapters>(new Request(new URL(manga.Identifier, this.URI)), data => 'chapters' in data && Array.isArray(data['chapters']));
        return chapters.map(({ name, slug }) => new Chapter(this, manga, `${manga.Identifier}/${slug}`, name));
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]> {
        const { token } = await FetchNextJS<{ token: string }>(new Request(new URL(chapter.Identifier, this.URI)), data => 'token' in data);
        const { images } = await FetchJSON<APIPages>(new Request(new URL(`./chapter-images?t=${token}`, this.apiURL), {
            headers: {
                Referer: this.URI.href
            }
        }));
        return images.map(image => new Page(this, chapter, new URL(image, this.URI)));
    }
}