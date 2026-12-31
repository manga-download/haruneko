import { Tags } from '../Tags';
import icon from './NicoManga.webp';
import { FetchJSON, FetchNextJS, FetchWindowScript } from '../platform/FetchProvider';
import { Chapter, DecoratableMangaScraper, Manga, type MangaPlugin, Page } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import { CleanTitle } from './templates/FlatManga';
import { GetBytesFromUTF8, GetUTF8FromBytes } from '../BufferEncoder';

function ClipBoardExtractor(element: HTMLElement, uri: URL) {
    return {
        id: uri.pathname,
        title: CleanTitle(element.textContent.split('-').slice(0, -1).join('-').trim())
    };
}

type JSONManga = {
    n?: string;
    name?: string;
    ur?: string;
    url?: string;
};

type JSONMangas = {
    items?: string | {
        n?: string;
        name?: string;
        ur?: string;
        url?: string;
    }[];
    pagination: {
        last_page: number;
    };
};

type ChaoticAnswer<T> = T & {
    payloadKey?: string;
    chaotic_payload?: string;
};

type JSONChapters = {
    chapters_list: {
        chapter: string;
        ur: string;
    }[];
};

type JSONPages = {
    images: string[];
};

@Common.MangaCSS(/^{origin}\/manga\d+\/[^/]+\.html$/, 'title', ClipBoardExtractor)
@Common.ImageAjax()
export default class extends DecoratableMangaScraper {

    public constructor() {
        super('nicomanga', 'NicoManga', 'https://nicomanga.com', Tags.Language.Japanese, Tags.Media.Manga, Tags.Source.Aggregator);
    }

    public override get Icon() {
        return icon;
    }

    public override Initialize(): Promise<void> {
        return FetchWindowScript(new Request(this.URI), `cookieStore.set('unlock_chapter_guest', '1')`);
    }

    public override async FetchMangas(provider: MangaPlugin): Promise<Manga[]> {
        let lastPage = 9999;
        type This = typeof this;
        return Array.fromAsync(async function* (this: This) {
            for (let page = 1; page <= lastPage; page++) {
                const { pagination: { last_page }, items } = await this.FetchChaotic<JSONMangas>(`/manga-list.html?p=${page}`, data => 'items' in data);
                const mangasData = typeof items === 'string' ? await this.DecryptPayload<JSONManga[]>(items, 'NicoManga') : items;
                const mangas = mangasData.map(({ n, name, ur, url }) => new Manga(this, provider, new URL(url ?? ur, this.URI).pathname, CleanTitle(name ?? n)));
                yield* mangas; lastPage = last_page;
            }
        }.call(this));
    }

    public override async FetchChapters(manga: Manga): Promise<Chapter[]> {
        const { chapters_list } = await this.FetchChaotic<JSONChapters>(manga.Identifier);
        return chapters_list.map(({ chapter, ur }) => new Chapter(this, manga, new URL(ur, this.URI).pathname, `Chapter ${chapter}`));
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]> {
        const { images } = await this.FetchChaotic<JSONPages>(chapter.Identifier);
        return images.map(image => new Page(this, chapter, new URL(image, this.URI)));
    }

    private async FetchChaotic<T extends JSONElement>(endpoint: string, predicate: (data: JSONObject<JSONElement> | JSONArray<JSONElement>) => unknown = undefined): Promise<T> {
        let data = await FetchNextJS<ChaoticAnswer<T>>(new Request(new URL(endpoint, this.URI)), value => 'payloadKey' in value || 'chaotic_payload' in value || predicate?.(value));
        if (data.payloadKey) {
            data = await FetchJSON<ChaoticAnswer<T>>(new Request(new URL(`./ad-frame/data?k=${data.payloadKey}`, this.URI)));
        }
        if (data.chaotic_payload) {
            data = this.DecryptPayload<T>(data.chaotic_payload, 'NicoMangaX2');
        }
        return data;
    }

    private DecryptPayload<T extends JSONElement>(message: string, key: string): T {
        let result = null;
        try {
            const keybytes = GetBytesFromUTF8(key);
            const decrypted = message.split('').map((char, index) => {
                return (char.codePointAt(0) || 0 - 19968) ^ keybytes[index % keybytes.length];
            });

            result = JSON.parse(GetUTF8FromBytes(new Uint8Array(decrypted)));
        } catch { }
        return result;
    }
}