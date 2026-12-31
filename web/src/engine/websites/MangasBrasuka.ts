import { Tags } from '../Tags';
import icon from './MangasBrasuka.webp';
import { AddAuroraAntiScraping, AuroraBase } from './templates/AuroraBase';

AddAuroraAntiScraping(/^https:\/\/mangasbrasuka\.org\/manga\/[^/]+\/\d+/, '0x4AAAAAAGJWjt4GW9mm0m-J');
export default class extends AuroraBase {

    public constructor() {
        super('mangasbrasuka', 'Mangas Brasuka', 'https://mangasbrasuka.org', Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Media.Manga, Tags.Language.Portuguese, Tags.Source.Scanlator);
    }

    public override get Icon() {
        return icon;
    }
}