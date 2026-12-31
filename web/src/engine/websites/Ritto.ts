import { Tags } from '../Tags';
import icon from './Ritto.webp';
import { DecoratableMangaScraper, type Manga, Chapter, Page } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import { FetchNextJS } from '../platform/FetchProvider';

type HydratedChapters = {
    filas: {
        n: string;
        titulo: string;
        versiones: {
            href: string;
            scan: string;
        }[];
    }[];
};

type HydratedPages = {
    paginas: string[];
};

@Common.MangaCSS(/^{origin}\/obra\/[^/]+$/, 'meta[property="og:title"]')
@Common.MangasMultiPageCSS<HTMLAnchorElement>('a.v-obra', Common.PatternLinkGenerator('/catalogo?pagina={page}'), 0, anchor => ({
    id: anchor.pathname,
    title: anchor.querySelector('.v-obra-t').textContent.trim()
}))
@Common.ImageAjax()
export default class extends DecoratableMangaScraper {

    public constructor() {
        super('ritto', 'Ritto', 'https://ritto.cc', Tags.Media.Manhua, Tags.Media.Manga, Tags.Source.Aggregator, Tags.Language.Spanish);
    }

    public override get Icon() {
        return icon;
    }

    public override async FetchChapters(manga: Manga): Promise<Chapter[]> {
        const { filas } = await FetchNextJS<HydratedChapters>(new Request(new URL(manga.Identifier, this.URI)), data => 'filas' in data);
        return filas.reduce((accumulator: Chapter[], entry) => {
            const chapters = entry.versiones.map(({ scan, href }) => new Chapter(this, manga, href, [`Cap. ${entry.n}`, entry.titulo, entry.versiones.length > 1 ? `[${scan}]` : undefined].joinTitleSegments()));
            accumulator.push(...chapters);
            return accumulator;
        }, []);
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]> {
        const { paginas } = await FetchNextJS<HydratedPages>(new Request(new URL(chapter.Identifier, this.URI)), data => 'paginas' in data);
        return paginas.map(url => new Page(this, chapter, new URL(url, this.URI)));
    }
}