import { Tags } from '../Tags';
import icon from './BilibiliManhua.webp';
import { DecoratableMangaScraper, type MangaPlugin, Manga, Chapter, Page } from '../providers/MangaPlugin';
import { Choice } from '../SettingsManager';
import { EngineResourceKey as E, WebsiteResourceKey as W } from '../../i18n/ILocale';
import { DRMProvider } from './Bilibili.DRM';
import * as Common from './decorators/Common';
import { TaskPool, Priority } from '../taskpool/TaskPool';
import { RateLimit } from '../taskpool/RateLimit';

type APIManga = {
    season_id?: number;
    id: number;
    title: string;
    ep_list: {
        id: number;
        is_locked: boolean;
        is_in_free: boolean;
        short_title: string;
        title: string;
    }[];
};

type APIPages = {
    images: {
        x: number;
        path: string;
    }[];
};

type APIImageTokens = {
    url: string;
    token: string;
    complete_url: string;
    hit_encrpyt: boolean;
}[];

type PageParam = {
    index: number
}

export default class extends DecoratableMangaScraper {

    readonly #drm: DRMProvider;
    private readonly mangasSequentialTaskPool = new TaskPool(1, new RateLimit(4, 1));
    private readonly imageFormat = new Choice('image.format',
        W.Plugin_Settings_ImageFormat,
        W.Plugin_Settings_ImageFormatInfo,
        '.png',
        { key: '.png', label: E.Settings_Global_Format_PNG },
        { key: '.jpeg', label: E.Settings_Global_Format_JPEG },
        { key: '.webp', label: E.Settings_Global_Format_WEBP },
    );

    public constructor() {
        super('bilibilimanhua', `哔哩哔哩 漫画 (Bilibili Manhua)`, 'https://manga.bilibili.com', Tags.Language.Chinese, Tags.Media.Manga, Tags.Source.Official);
        this.#drm = new DRMProvider(this.URI);
        this.Settings.imageFormat = this.imageFormat;
        this.imageTaskPool.RateLimit = new RateLimit(1, 1);
    }

    public override get Icon() {
        return icon;
    }

    public override ValidateMangaURL(url: string): boolean {
        return new RegExp(`^${this.URI.origin}/detail/mc([\\d]+)`).test(url);
    }

    public override async FetchManga(provider: MangaPlugin, url: string): Promise<Manga> {
        const { id, title } = await this.#drm.FetchTwirp<APIManga>(new URL(url), 'ComicDetail', {
            comic_id: parseInt(url.match(/\/mc(\d+)/).at(1))
        });
        return new Manga(this, provider, `${id}`, title);
    }

    public override async FetchMangas(provider: MangaPlugin): Promise<Manga[]> {
        const cancellator = new AbortController();
        try {
            const mangaList: Manga[] = [];
            for (let page = 1, run = true; run; page++) {
                const mangas = await this.mangasSequentialTaskPool.Add(() => this.GetMangasFromPage(page, provider), Priority.Low, cancellator.signal);
                mangas.length > 0 ? mangaList.push(...mangas) : run = false;
            }
            return mangaList;
        } finally {
            cancellator.abort();
        }
    }

    private async GetMangasFromPage(page: number, provider: MangaPlugin): Promise<Manga[]> {
        const data = await this.#drm.FetchTwirp<APIManga[]>(new URL('/classify?styles=-1&areas=-1&status=-1&prices=-1&orders=0&special=0', this.URI), 'ClassPage', {
            style_id: -1,
            area_id: -1,
            is_free: -1,
            is_finish: -1,
            order: 0,
            page_size: 500,
            page_num: page
        });
        return data.map(({ season_id: id, title }) => new Manga(this, provider, `${id}`, title));
    }

    public override async FetchChapters(manga: Manga): Promise<Chapter[]> {
        const { ep_list } = await this.#drm.FetchTwirp<APIManga>(new URL(`/detail/mc${manga.Identifier}`, this.URI), 'ComicDetail', {
            comic_id: parseInt(manga.Identifier)
        });
        return ep_list
            .filter(entry => entry.is_in_free || !entry.is_locked)
            .map(({ id, short_title: shortTitle, title }) => new Chapter(this, manga, `${id}`, [shortTitle, title].join(' - ').trim()));
    }

    public override async FetchPages(chapter: Chapter): Promise<Page<PageParam>[]> {
        const epId = parseInt(chapter.Identifier);
        const chapterUrl = new URL(`/detail/mc${chapter.Parent.Identifier}/${epId}`, this.URI);
        const { images } = await this.#drm.FetchTwirp<APIPages>(chapterUrl, 'GetImageIndex', { ep_id: epId });
        const tokens = await this.#drm.FetchTwirp<APIImageTokens>(chapterUrl, 'ImageToken', {
            m1: await this.#drm.GetPublicKey(),
            urls: JSON.stringify(images.map(image => {
                const quality = image.x > 0 ? 1600 : 1100;
                return new URL(`${image.path}@${quality}w${this.imageFormat.Value}`, this.URI.origin).pathname;
            })),
        }, false);
        return tokens.map(({ complete_url: completeUrl, url, token }, index) => {
            const pageUrl = new URL(completeUrl ?? `${url}?token=${token}`);
            pageUrl.searchParams.set('code', 'DanmakuInfo');
            return new Page<PageParam>(this, chapter, pageUrl, { index });
        });
    }

    public override async FetchImage(page: Page<PageParam>, priority: Priority, signal: AbortSignal): Promise<Blob> {
        const blob = await Common.FetchImageAjax.call(this, page, priority, signal, true);
        if (blob.type.startsWith('image/')) return blob;
        console.log(`Encrypted image detected for ${page.Parameters.index}, decrypting...`);
        return this.#drm.DecryptImage(await blob.arrayBuffer(), page.Link.searchParams.get('cpx'), page.Link.searchParams.get('ts'));
    }
}
