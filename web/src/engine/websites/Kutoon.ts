import { Tags } from '../Tags';
import icon from './Kutoon.webp';
import { type Chapter, Page, DecoratableMangaScraper } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import { FetchHTML } from '../platform/FetchProvider';
import type { Priority } from '../taskpool/DeferredTask';
import { GetBase64FromBytes, GetBytesFromBase64, GetBytesFromUTF8 } from '../BufferEncoder';
import { DecryptAES } from '../Crypto';
import { Exception } from '../Error';
import { WebsiteResourceKey as R } from '../../i18n/ILocale';

type PageKey = {
    key: string;
};

@Common.MangaCSS(/^{origin}\/comic\/[^/]+$/, 'div.cm_main > h1')
@Common.MangasMultiPageCSS('a.poster', Common.PatternLinkGenerator('/category?page={page}'), 0, Common.AnchorInfoExtractor(true))
@Common.ChaptersSinglePageCSS('a.ep', undefined, Common.AnchorInfoExtractor(true), true)
export default class extends DecoratableMangaScraper {

    public constructor() {
        super('favcomic', 'Kutoon', 'https://www.kutoon.com', Tags.Media.Manga, Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Language.Multilingual, Tags.Source.Official);
    }

    public override get Icon() {
        return icon;
    }

    public override async FetchPages(chapter: Chapter): Promise<Page<PageKey>[]> {
        const doc = await FetchHTML(new Request(new URL(chapter.Identifier, this.URI)));
        const [reader] = doc.querySelectorAll<HTMLElement>('.comic_chapter_box');
        if (reader.getAttribute('code') != '0') {
            throw new Exception(R.Plugin_Common_Chapter_UnavailableError);
        }
        const encryptedKey = GetBytesFromBase64(reader.getAttribute('data-k'));
        const key = new Uint8Array(await DecryptAES(encryptedKey.slice(16), GetBytesFromUTF8('LAWd6KPgCzOtjxGN'), { name: 'AES-CBC', iv: encryptedKey.slice(0, 16) }));
        const images = [...doc.querySelectorAll('#content > img[data-src]')].map(img => img.getAttribute('data-src'));
        return images.map(image => new Page<PageKey>(this, chapter, new URL(image), { key: GetBase64FromBytes(key), Referer: this.URI.href }));
    }

    public override async FetchImage(page: Page<PageKey>, priority: Priority, signal: AbortSignal): Promise<Blob> {
        const blob = await Common.FetchImageAjax.call(this, page, priority, signal);
        return !page.Parameters.key ? blob : this.DecryptImage(await blob.arrayBuffer(), page.Parameters.key);

    }
    private async DecryptImage(buffer: ArrayBuffer, key: string): Promise<Blob> {
        const message = new Uint8Array(buffer);
        return Common.GetTypedData(await DecryptAES(message.slice(16), GetBytesFromBase64(key), { name: 'AES-CBC', iv: message.slice(0, 16) }));
    }
}