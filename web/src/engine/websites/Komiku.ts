import { Tags } from '../Tags';
import icon from './Komiku.webp';
import { Chapter, DecoratableMangaScraper, Manga, type MangaPlugin, Page } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import { FetchJSON } from '../platform/FetchProvider';

type APIMangas = {
    items: {
        slug: string;
        title: string;
    }[];
};

type APIChapters = {
    chapters: {
        number: number;
    }[];
};

type APIPages = {
    pages: {
        src: string;
    }[];
};

@Common.MangaCSS(/^{origin}\/manga\/[^/]+$/, 'h1#comic-title', (el, uri) => ({
    id: uri.pathname.split('/').at(-1),
    title: el.textContent.replace(/^komik/i, '').trim(),
}))
@Common.ImageAjax()
export default class extends DecoratableMangaScraper {

    public readonly apiURL = `${this.URI.origin}/api/`;

    public constructor() {
        super('komiku', `Komiku`, 'https://komiku.to', Tags.Language.Indonesian, Tags.Media.Manga, Tags.Source.Aggregator);
    }

    public override get Icon() {
        return icon;
    }

    public override async FetchMangas(provider: MangaPlugin): Promise<Manga[]> {
        type This = typeof this;
        return Array.fromAsync(async function* (this: This) {
            for (let page = 1, run = true; run; page++) {
                const { items } = await FetchJSON<APIMangas>(new Request(new URL(`./comics?page=${page}&per_page=60`, this.apiURL)));
                const mangas = items.map(({ slug, title }) => new Manga(this, provider, slug, title));
                mangas.length > 0 ? yield* mangas : run = false;
            }
        }.call(this));
    }

    public override async FetchChapters(manga: Manga) : Promise<Chapter[]> {
        const { chapters } = await FetchJSON<APIChapters>(new Request(new URL(`./comics/${manga.Identifier}/chapters`, this.apiURL)));
        return chapters.sort((self, other) => other.number - self.number)
            .map(({ number }) => new Chapter(this, manga, `${number}`, `Chapter ${number}`));
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]>{
        const { pages } = await FetchJSON<APIPages>(new Request(new URL(`./comics/${chapter.Parent.Identifier}/chapters/${chapter.Identifier}/pages`, this.apiURL)));
        return pages.map(({ src }) => new Page(this, chapter, new URL(src, this.URI)));
    }
}