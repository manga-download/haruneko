import { Tags } from '../Tags';
import icon from './Usagi.webp';
import { DecoratableMangaScraper } from '../providers/MangaPlugin';
import * as Common from './decorators/Common';
import * as Grouple from './decorators/Grouple';
import { FetchWindowScript } from '../platform/FetchProvider';

@Common.MangaCSS(/^{origin}/, Grouple.queryMangaTitle)
@Grouple.MangasMultiPageAJAX()
@Common.ChaptersSinglePageJS(Grouple.chapterScript, 500)
@Grouple.PagesSinglePageJS()
@Grouple.ImageWithMirrors()
export default class extends DecoratableMangaScraper {

    public constructor() {
        super('usagi', 'Usagi', 'https://web.usagi.one', Tags.Media.Manga, Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Language.Russian, Tags.Source.Aggregator);
    }

    public override get Icon() {
        return icon;
    }

    public override async Initialize(): Promise<void> {
        this.URI.href = await FetchWindowScript(new Request(this.URI, {
            headers: {
                Referer: 'https://3.grouple.co/'
            }
        }), 'window.location.origin');
        console.log(`Assigned URL '${this.URI}' to ${this.Title}`);
    }
}