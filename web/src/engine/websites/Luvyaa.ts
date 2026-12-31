import { Tags } from '../Tags';
import icon from './Luvyaa.webp';
import { Chapter, DecoratableMangaScraper, Manga, Page, type MangaPlugin } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import { FetchJSON } from '../platform/FetchProvider';
import { FisherYates, Mulberry32 } from '../Random';
import type { Priority } from '../taskpool/DeferredTask';
import DeScramble from '../transformers/ImageDescrambler';

type APIResult<T> = {
    data: T;
};

type APIManga = {
    publicId: string;
    title: string;
    chapters: {
        publicId: string;
        chapterNumber: string;
    }[];
};

type APIMangas = APIResult<APIManga[]>;
type APIChapters = APIResult<APIManga>;

type Scramble = {
    v: number; // version. 2 is a grid layout, other is horizontal strips
    s: number; // PRNG seed
    c?: number; // columns count (v2)
    r?: number; // rows count (v2)
    n?: number; // strips count (legacy)
};

type APIPages = APIResult<{
    images: {
        url: string;
        scramble?: Scramble;
    }[];
}>;

type ScrambleParameters = {
    scramble?: Scramble;
};

type ScrambleGrid = {
    cols: number;
    rows: number;
    tileWidth: number;
    tileHeight: number;
    gridWidth: number;
    gridHeight: number;
    remainderWidth: number;
    remainderHeight: number;
};

@Common.MangaCSS(/^{origin}\/komik\/[^/]+$/, 'nav > span:last-of-type', (element, uri) => ({
    id: uri.pathname.split('/').at(-1),
    title: element.textContent.trim()
}))
export default class extends DecoratableMangaScraper {

    private readonly apiURL = `${this.URI.origin}/api/v1/`;

    public constructor() {
        super('luvyaa', 'Luvyaa', 'https://v7.luvyaa.co', Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Language.Indonesian, Tags.Source.Scanlator);
    }

    public override get Icon() {
        return icon;
    }

    public override async FetchMangas(provider: MangaPlugin): Promise<Manga[]> {
        type This = typeof this;
        return Array.fromAsync(async function* (this: This) {
            for (let page = 1, run = true; run && page <= 100; page++) {
                const { data } = await FetchJSON<APIMangas>(new Request(new URL(`./comics?page=${page}&limit=40`, this.apiURL)));
                const mangas = data.map(({ publicId, title }) => new Manga(this, provider, publicId, title));
                mangas.length > 0 ? yield* mangas : run = false;
            }
        }.call(this));
    }

    public override async FetchChapters(manga: Manga): Promise<Chapter[]> {
        const { data: { chapters } } = await FetchJSON<APIChapters>(new Request(new URL(`./comics/${manga.Identifier}`, this.apiURL)));
        return chapters.map(({ publicId, chapterNumber }) => new Chapter(this, manga, publicId, `Chapter ${Number(chapterNumber)}`));
    }

    public override async FetchPages(chapter: Chapter): Promise<Page<ScrambleParameters>[]> {
        const { data: { images } } = await FetchJSON<APIPages>(new Request(new URL(`./chapters/${chapter.Identifier}/images`, this.apiURL)));
        return images.map(({ url, scramble }) => new Page<ScrambleParameters>(this, chapter, new URL(url, this.URI), { scramble }));
    }

    public override async FetchImage(page: Page<ScrambleParameters>, priority: Priority, signal: AbortSignal): Promise<Blob> {
        const blob = await Common.FetchImageAjax.call(this, page, priority, signal);
        const { scramble } = page.Parameters;
        if (!scramble) return blob;

        return DeScramble(blob, async (image, ctx) => {

            const { cols, rows, tileWidth, tileHeight, gridWidth, gridHeight, remainderWidth, remainderHeight } = this.CalculateGrid(image.width, image.height, scramble);
            const tileCount = cols * rows;
            if (tileCount < 2) {
                ctx.drawImage(image, 0, 0);
                return;
            }

            const destinationIndexes = this.Shuffle(scramble.s, tileCount);
            for (let sourceIndex = 0; sourceIndex < tileCount; sourceIndex++) {
                const destinationIndex = destinationIndexes[sourceIndex];
                const sourceX = sourceIndex % cols * tileWidth;
                const sourceY = Math.floor(sourceIndex / cols) * tileHeight;
                const destinationX = destinationIndex % cols * tileWidth;
                const destinationY = Math.floor(destinationIndex / cols) * tileHeight;
                ctx.drawImage(image, sourceX, sourceY, tileWidth, tileHeight, destinationX, destinationY, tileWidth, tileHeight);
            }

            if (remainderWidth > 0) {
                ctx.drawImage(image, gridWidth, 0, remainderWidth, gridHeight, gridWidth, 0, remainderWidth, gridHeight);
            }
            if (remainderHeight > 0) {
                ctx.drawImage(image, 0, gridHeight, image.width, remainderHeight, 0, gridHeight, image.width, remainderHeight);
            }
        });
    }

    /**
     * Calculates the scrambled grid and unchanged image margins. Legacy strips are represented as a single-column grid.
     *
     * @param width - Image width in pixels.
     * @param height - Image height in pixels.
     * @param scramble - Image scramble metadata.
     * @returns Grid geometry, or a zero-tile grid when the image is too small to scramble.
     */
    private CalculateGrid(width: number, height: number, scramble: Scramble): ScrambleGrid {
        const totalWidth = Math.max(0, Math.floor(width));
        const totalHeight = Math.max(0, Math.floor(height));
        const emptyGrid: ScrambleGrid = {
            cols: 0,
            rows: 0,
            tileWidth: 0,
            tileHeight: 0,
            gridWidth: 0,
            gridHeight: 0,
            remainderWidth: totalWidth,
            remainderHeight: totalHeight
        };

        if (scramble.v !== 2) {
            const stripLimit = Math.min(20, Math.max(4, Math.floor(scramble.n ?? 8)));
            const tileHeight = Math.floor(Math.floor(totalHeight / stripLimit) / 8) * 8;
            if (totalHeight < 16 || tileHeight < 8) return emptyGrid;

            const rows = Math.min(stripLimit, Math.floor(totalHeight / tileHeight));
            if (rows < 2) return emptyGrid;

            const gridHeight = tileHeight * rows;
            return {
                cols: 1,
                rows,
                tileWidth: totalWidth,
                tileHeight,
                gridWidth: totalWidth,
                gridHeight,
                remainderWidth: 0,
                remainderHeight: totalHeight - gridHeight
            };
        }

        const targetCols = Math.min(10, Math.max(2, Math.floor(scramble.c ?? 4)));
        const targetRows = Math.min(10, Math.max(2, Math.floor(scramble.r ?? 5)));
        if (totalWidth < 8 || totalHeight < 8) return emptyGrid;

        const tileWidth = Math.floor(Math.floor(totalWidth / targetCols) / 8) * 8;
        const tileHeight = Math.floor(Math.floor(totalHeight / targetRows) / 8) * 8;
        if (tileWidth < 8 || tileHeight < 8) return emptyGrid;

        const cols = Math.min(targetCols, Math.floor(totalWidth / tileWidth));
        const rows = Math.min(targetRows, Math.floor(totalHeight / tileHeight));
        if (cols * rows < 2) return emptyGrid;

        const gridWidth = tileWidth * cols;
        const gridHeight = tileHeight * rows;
        return {
            cols,
            rows,
            tileWidth,
            tileHeight,
            gridWidth,
            gridHeight,
            remainderWidth: totalWidth - gridWidth,
            remainderHeight: totalHeight - gridHeight
        };
    }

    /**
     * Reproduces the reader's seeded permutation, swapping the first two entries if the shuffle is the identity.
     *
     * @param seed - Seed for the pseudo-random generator.
     * @param size - Number of tiles or strips to permute.
     * @returns Destination indices indexed by source tile or strip.
     */
    private Shuffle(seed: number, size: number) {
        const count = Math.max(0, Math.floor(size));
        const random = Mulberry32(seed).map(value => value / 2 ** 32);
        const indices = FisherYates.WithScaledDerivation(random).Shuffle(...Array.from({ length: count }, (_, index) => index));

        if (indices.length > 1 && indices.every((value, index) => value === index)) {
            [indices[0], indices[1]] = [indices[1], indices[0]];
        }
        return indices;
    }
}