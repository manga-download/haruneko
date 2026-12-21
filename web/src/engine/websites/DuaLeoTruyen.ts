import { Tags } from '../Tags';
import icon from './DuaLeoTruyen.webp';
import { FetchHTML, FetchWindowScript } from '../platform/FetchProvider';
import { type Chapter, DecoratableMangaScraper, Page } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import { GetBytesFromHex, GetBytesFromURLBase64, GetBytesFromUTF8, GetHexFromBytes, GetUTF8FromBytes } from '../BufferEncoder';
import { XOR } from '../Crypto';
import { LCG } from '../Random';

// TODO: Are all of these fields really used?
type PagesConfig = {
    a: string; // image/canvas attribute
    b: string; // image/canvas attribute
    c: number; // increment for LCG
    cc: string; // canvas classes
    ci: string; // image classes
    e: string; // image attribute
    h: string[]; // CDN hosts
    k: string; // hex string => HMAC key
    m: number; // Multiplicator for LCG
    p: string; // random version prefix for image name
    t: string[]; //canvas tokens
    x: number; //seed mask
};

@Common.MangaCSS(/^{origin}\/truyen-tranh\/[^/]+$/, 'ol.breadcrumb li:last-of-type')
@Common.MangasMultiPageCSS<HTMLAnchorElement>('div.li_truyen > a:has(img)', Common.PatternLinkGenerator('/truyen-hoan-thanh?page={page}'), 0, anchor => ({
    id: anchor.pathname,
    title: anchor.querySelector<HTMLDivElement>('div.name').textContent.trim()
}))
@Common.ChaptersSinglePageCSS('div.chapter-item a', undefined, Common.AnchorInfoExtractor(true))
@Common.ImageAjax()
export default class extends DecoratableMangaScraper {

    public constructor() {
        super('dualeotruyen', 'DuaLeoTruyen', 'https://dualeotruyenet.com', Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Media.Manga, Tags.Language.Vietnamese, Tags.Source.Aggregator, Tags.Accessibility.DomainRotation, Tags.Rating.Pornographic);
    }

    public override get Icon() {
        return icon;
    }

    public override async Initialize(): Promise<void> {
        // Latest Domain: https://www.facebook.com/dualeotruyen2/about
        this.URI.href = await FetchWindowScript(new Request(this.URI), `window.location.origin;`, 0);
        console.log(`Assigned URL '${this.URI}' to ${this.Title}`);
    }

    public override async FetchPages(chapter: Chapter): Promise<Page[]> {
        const chapterURL = new URL(chapter.Identifier, this.URI);

        const dom = await FetchHTML(new Request(chapterURL, {
            headers: {
                'Sec-Fetch-Dest': 'document',
                'Sec-Fetch-Mode': 'navigate',
                'Sec-Fetch-Site': 'same-origin'
            }
        }));

        const cfg = await this.ReadConfigFromScript(dom);
        const { cc, ci, a, t } = cfg;

        const canvases = dom.querySelectorAll(`canvas.${cc}`);
        for (let index = 0; index < canvases.length; index++) {
            canvases[index].setAttribute('__v7', t[index]);
        }

        const targets = `img.${ci}[${a}], canvas.${cc}`;
        const imgs = [...dom.querySelectorAll<HTMLImageElement | HTMLCanvasElement>(targets)];

        // Filter decoys pages
        const pages = await Promise.all(
            imgs.map(async (element) => {
                const link = await this.PageExtractor(element, cfg);
                return link ? new Page(this, chapter, new URL(link, chapterURL), { Referer: this.URI.href }) : null;
            })
        );
        return pages.filter(page => page);
    }

    private async PageExtractor(img: HTMLImageElement | HTMLCanvasElement, cfg: PagesConfig): Promise<string | null> {
        let result = null;
        const uri = this.UnpackImageToken(img, cfg);

        // now we have a pseudo URL. The last part of the pathname still needs decryption and validation.
        const { k, p } = cfg;
        const secretBytes = GetBytesFromHex(k);

        let [, basename, extension] = uri.pathname.match(/\/([^./]+)\.(.*)$/);
        try {
            basename = basename.slice(p.length);
            const payload = GetBytesFromURLBase64(basename);

            const mac = GetHexFromBytes(payload.subarray(0, 8));
            const cipher = payload.subarray(8, payload.length - 10);
            const nonce = payload.subarray(payload.length - 10);
            const xorKey = await this.ComputeV13Key(nonce, secretBytes, cipher.length);

            const nameBytes = XOR(cipher, xorKey);
            const message = new Uint8Array([...nameBytes, ...cipher, ...nonce]);

            // HMAC is used to filter decoys (fake pages)
            const key = await crypto.subtle.importKey('raw', secretBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
            const signature = GetHexFromBytes(new Uint8Array(await crypto.subtle.sign('HMAC', key, message)));

            if (mac === signature.substring(0, 16)) {
                // Real page
                uri.pathname = uri.pathname.split('/').toSpliced(-1, 1, `${GetUTF8FromBytes(nameBytes)}.${extension}`).join('/');
                result = uri.href;
            } else {
                // Fake page
                result = null;
            }

        } catch { }

        return result;
    }

    /**
     * Extract and decrypt the config from the chapter page script.
     * The config is used to decrypt the image URLs.
     */
    private async ReadConfigFromScript(doc: HTMLDocument): Promise<PagesConfig> {

        const scripts = Array.from(doc.querySelectorAll('script')).reverse();
        let configDatascript = null;
        const attributes: string[] = [];

        for (const script of scripts) {
            attributes.length = 0;
            if (script.attributes.length < 5) {
                continue;
            }
            for (const attr of script.attributes) {
                if (/^data-[a-z][a-z0-9]{6}$/.test(attr.name)) {
                    attributes.push(attr.name);
                }
            }
            if (attributes.length === 5) {
                configDatascript = script;
                break;
            }
        };

        attributes.sort((self, other) => self < other ? -1 : 1);

        const raw = attributes.map(attr => configDatascript.getAttribute(attr)).join('');
        const decodedRaw = GetBytesFromURLBase64(raw);
        const seed2 = decodedRaw.subarray(decodedRaw.length - 2);
        const magic = GetBytesFromUTF8('q4Xr');
        const prefix = new Uint8Array(magic.length + seed2.length);
        prefix.set(magic, 0);
        prefix.set(seed2, magic.length);
        const stream = await this.ComputeV13Key(prefix, new Uint8Array(), decodedRaw.length - 2);
        const bytes = decodedRaw.subarray(0, decodedRaw.length - 2);

        const cfg = JSON.parse(GetUTF8FromBytes(XOR(bytes, stream)));
        return {
            b: cfg[0], p: cfg[1], h: cfg[2], ci: cfg[3], t: cfg[4], x: cfg[5],
            k: cfg[6], a: cfg[7], c: cfg[8], cc: cfg[9], m: cfg[10], e: cfg[11]
        };
    }

    private async ComputeV13Key(prefix: Uint8Array, suffix: Uint8Array, length: number): Promise<Uint8Array<ArrayBuffer>> {
        const stream = new Uint8Array(length);
        let filled = 0;
        let counter = 0;
        while (filled < stream.length) {
            const material = new Uint8Array(prefix.length + 2 + suffix.length);
            material.set(prefix, 0);
            material[prefix.length] = counter >>> 8 & 255;
            material[prefix.length + 1] = counter & 255;
            material.set(suffix, prefix.length + 2);
            counter++;

            const block = await crypto.subtle.digest('SHA-256', material);
            const count = Math.min(block.byteLength, stream.length - filled);
            stream.set(new Uint8Array(block, 0, count), filled);
            filled += count;
        }
        return stream;
    }

    /**
     * Use IMG/canvas attributes to generate an `URL` for the image.
     */
    private UnpackImageToken(img: HTMLImageElement | HTMLCanvasElement, cfg: PagesConfig): URL {
        const { a: attribute1, b: attribute2, e: attribute3, x: seedMask, m: multiplier, c: increment, h: hosts } = cfg;
        if (img instanceof HTMLCanvasElement) {
            return this.UnmaskToken(hosts, img.getAttribute('__v7'), seedMask ^ 0x5C, 181, 103, 27, true);
        }
        const raw = `${img.getAttribute(attribute3)}${img.getAttribute(attribute1)}${img.getAttribute(attribute2)}`;
        return this.UnmaskToken(hosts, raw, seedMask, multiplier, increment, 29, false);
    }

    /**
     * Decrypt image "URL" using LCG and XOR
     */
    private UnmaskToken(hosts: string[], token: string, seedMask: number, mul: number, add: number, mix: number, seedAtEnd: boolean): URL {

        const bytes = GetBytesFromURLBase64(token);
        const offset = seedAtEnd ? 0 : 1;
        const state = bytes[seedAtEnd ? bytes.length - 1 : 0] ^ seedMask;
        const decoded = new Uint8Array(bytes.length - 1);

        const rng = LCG(state, mul, add, 256);
        for (let index = 0; index < decoded.length; index++) {
            decoded[index] = bytes[index + offset] ^ rng.next().value ^ index * mix & 255;
        }

        const result = GetUTF8FromBytes(decoded);
        const hostIndex = result.charCodeAt(0) - 97;

        return new URL(result.substring(1), hosts[hostIndex]);
    }
}