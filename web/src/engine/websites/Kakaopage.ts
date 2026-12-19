import { Tags } from '../Tags';
import icon from './Kakaopage.webp';
import { FetchJSON } from '../platform/FetchProvider';
import { Chapter, DecoratableMangaScraper, Manga, type MangaPlugin, Page } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import type { Priority } from '../taskpool/DeferredTask';
import { GetBytesFromURLBase64 } from '../BufferEncoder';
import { Exception } from '../Error';
import { WebsiteResourceKey as R } from '../../i18n/ILocale';
import { DecryptAES } from '../Crypto';

type APIResult<T> = {
    result: T;
};

type APIManga = APIResult<{
    content: {
        title: string;
    };
}>;

type APIChapters = APIResult<{
    has_next: boolean;
    list: {
        cursor_index: number;
        item: {
            product_id: number;
            title: string;
        };
    }[];
}>;

type APIPages = {
    viewer_data?: {
        imageDownloadData: {
            files: {
                decryptKey: string;
                secureUrl: string;
            }[];
            isEncrypted: boolean;
        };
    };
};

type PageKey = {
    key: string | undefined;
};

@Common.MangasNotSupported()
export default class extends DecoratableMangaScraper {

    private readonly apiURL = 'https://bff-page.kakao.com/api/gateway/api/';

    public constructor() {
        super('kakaopage', 'Page Kakao (카카오페이지)', 'https://page.kakao.com', Tags.Media.Manga, Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Language.Korean, Tags.Source.Official);
    }

    public override get Icon() {
        return icon;
    }

    public override ValidateMangaURL(url: string): boolean {
        return new RegExpSafe(`^${this.URI.origin}/content/[\\d]+(/)?$`).test(url);
    }

    public override async FetchManga(provider: MangaPlugin, url: string): Promise<Manga> {
        const id = new URL(url).pathname.match(/content\/(\d+)/).at(1);
        const { result: { content: { title } } } = await this.FetchAPI<APIManga>(`./v1/content/overview?series_id=${id}`);
        return new Manga(this, provider, id, title);
    }

    public override async FetchChapters(manga: Manga): Promise<Chapter[]> {
        const { result: { list } } = await this.FetchAPI<APIChapters>(`./v2/content/product/list?series_id=${manga.Identifier}&cursor_index=0&window_size=9999`);
        return list.map(({ item: { product_id: productId, title } }) => new Chapter(this, manga, `${productId}`, title.replace(manga.Title, '').trim() || title)).reverse();
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]> {
        const { viewer_data } = await this.FetchAPI<APIPages>(`./v1/viewer/data?series_id=${chapter.Parent.Identifier}&product_id=${chapter.Identifier}`);
        if (!viewer_data?.imageDownloadData) {
            throw new Exception(R.Plugin_Common_Chapter_UnavailableError);
        }
        const { imageDownloadData: { files, isEncrypted } } = viewer_data;
        return files.map(({ secureUrl, decryptKey }) => new Page<PageKey>(this, chapter, new URL(secureUrl), { key: isEncrypted ? decryptKey : undefined }));
    }

    public override async FetchImage(page: Page<PageKey>, priority: Priority, signal: AbortSignal): Promise<Blob> {
        const blob = await Common.FetchImageAjax.call(this, page, priority, signal);
        return page.Parameters.key ? await this.DecryptImage(blob, page.Parameters.key) : blob;
    }

    private async DecryptImage(blob: Blob, key: string): Promise<Blob> {
        const rawBuffer = await blob.arrayBuffer();
        return Common.GetTypedData(await DecryptAES(rawBuffer.slice(12), GetBytesFromURLBase64(key), { name: 'AES-GCM', iv: rawBuffer.slice(0, 12) }));
    }

    private async FetchAPI<T extends JSONElement>(endpoint: string): Promise<T> {
        return FetchJSON<T>(new Request(new URL(endpoint, this.apiURL), {
            headers: {
                Referer: this.URI.href,
                Origin: this.URI.origin
            }
        }));
    }
}