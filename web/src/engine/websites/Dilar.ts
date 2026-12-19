import { Tags } from '../Tags';
import icon from './Dilar.webp';
import { Chapter, DecoratableMangaScraper, Page, Manga, type MangaPlugin } from '../providers/MangaPlugin';
import { Fetch, FetchJSON, FetchWindowScript } from '../platform/FetchProvider';
import { Delay } from '../BackgroundTimers';
import { DRMProvider, type APIPages, type EncryptedResult } from './Dilar.DRM';
import type { Priority } from '../taskpool/DeferredTask';

type APIMangas = {
    series: APIManga[];
};

type APIManga = {
    id: string;
    title: string;
    chapters: APIChapter[];
};

type APIChapter = {
    chapter: string;
    releases: {
        id: string;
        teams: {
            name: string;
        }[];
    }[];
};

export default class extends DecoratableMangaScraper {
    private readonly apiHeaders = {
        'X-Crypto-Caps': '1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17',
        'X-Client-Form': 'desktop',
    };

    private readonly apiURL = 'https://dilar.tube/api/';
    #drm: DRMProvider = undefined;

    public constructor() {
        super('dilar', `Dilar`, 'https://dilar.tube', Tags.Language.Arabic, Tags.Media.Manga, Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Source.Aggregator);
    }
    public override get Icon() {
        return icon;
    }

    public override async Initialize(): Promise<void> {
        super.Initialize();
        this.#drm = new DRMProvider(this.URI.origin);
    }

    public override ValidateMangaURL(url: string): boolean {
        return new RegExp(`^${this.URI.origin}/series/\\d+/[^/]+$`).test(url);
    }

    public override async FetchManga(provider: MangaPlugin, url: string): Promise<Manga> {
        const { id, title } = await this.FetchAPI<APIManga>(`./series/${url.split('/').at(-2)}`);
        return new Manga(this, provider, id, title);
    }

    public override async FetchMangas(provider: MangaPlugin): Promise<Manga[]> {
        type This = typeof this;
        return Array.fromAsync(async function* (this: This) {
            for (let page = 1, run = true; run; page++) {
                await Delay(500);
                const { series } = await this.FetchAPI<APIMangas>(`./series/?page=${page}`);
                const mangas = !series ? [] : series.map(({ id, title }) => new Manga(this, provider, id, title));
                mangas.length > 0 ? yield* mangas : run = false;
            }
        }.call(this));
    }

    public override async FetchChapters(manga: Manga): Promise<Chapter[]> {
        const { chapters } = await this.FetchAPI<APIManga>(`./series/${manga.Identifier}/chapters`);
        return chapters.reduce((accumulator: Chapter[], entry) => {
            const chapters = entry.releases.map(({ id, teams }) => new Chapter(this, manga, id, `${entry.chapter} [${teams.at(0).name}]`));
            accumulator.push(...chapters);
            return accumulator;
        }, []);
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]> {
        const chapterEndpoint = new URL(`./chapters/${chapter.Identifier}`, this.apiURL);
        const enrollToken = await this.#drm.GetClientToken(true);

        // This request set an access cookie > fetch in browser
        const unlockToken = await FetchWindowScript<string>(new Request(this.URI), `
            new Promise( async(resolve, reject) => {

                try {
                    const response = await fetch('${chapterEndpoint.href}/unlock/free', {
                        method: 'POST',
                        headers: {
                            'X-Crypto-Caps': '${this.apiHeaders['X-Crypto-Caps']}',
                            'X-Client-Form': '${this.apiHeaders['X-Client-Form']}',
                            'X-Client-Token': '${enrollToken}',
                            'X-DH-Pub': '${await this.#drm.GetClientPubB64()}'
                        }
                    });

                    const data = await response.json();
                    return resolve(data.token);

                } catch (error) {
                    reject(error);
                }
            });

        `);

        const response = await this.FetchAPI<APIPages>(chapterEndpoint.href, undefined, { 'X-Unlock-Free-Chapter': unlockToken });
        const { media_token, assets_enc } = response;
        const { pages, storage_key } = assets_enc ? await this.#drm.DecryptAssets(assets_enc, unlockToken, media_token) : response;
        return pages.map(({ url }) => new Page(this, chapter, new URL(`/uploads/releases/${storage_key}/hq/${url}?t=${encodeURIComponent(media_token)}`, this.URI)), { Referer: this.URI.href });
    }

    private async FetchAPI<T extends JSONElement>(endpoint: string, body: string = undefined, parameters: Record<string, string> = undefined, enforceToken: boolean = false): Promise<T> {
        const token = await this.#drm.GetClientToken(enforceToken);
        const request = new Request(new URL(endpoint, this.apiURL), {
            method: body ? 'POST' : 'GET',
            body,
            headers: {
                'X-DH-Pub': await this.#drm.GetClientPubB64(),
                ...token && { 'X-Client-Token': token }
            }
        });
        //set default fixed parameters
        Object.entries(this.apiHeaders).forEach(([name, value]) => request.headers.set(name, value));
        if (body) request.headers.set('Content-Type', 'application/json');
        if (parameters) Object.entries(parameters).forEach(([name, value]) => request.headers.set(name, value));

        const response = await FetchJSON<T | EncryptedResult>(request);
        return this.#drm.IsEncryptedResult(response) ? this.#drm.Decrypt<T>(response) : response;
    }

    public override async FetchImage(page: Page, priority: Priority, signal: AbortSignal): Promise<Blob> {
        return this.imageTaskPool.Add(async () => {
            return (await Fetch(new Request(page.Link, {
                credentials: 'include',
                signal,
                headers: {
                    Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
                    Referer: this.URI.href,
                    'Sec-Fetch-Site': 'same-origin'
                },
            }))).blob();
        }, priority, signal);
    }

}