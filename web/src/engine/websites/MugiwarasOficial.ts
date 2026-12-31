import { Tags } from '../Tags';
import icon from './MugiwarasOficial.webp';
import { AddAuroraAntiScraping, AuroraBase } from './templates/AuroraBase';

AddAuroraAntiScraping(/^https:\/\/mugiwarasoficial\.org\/manga\/[^/]+\/\d+/, '0x4AAAAAAGJWplaQoHofaEt0');

export default class extends AuroraBase {

    public constructor() {
        super('mugiwarasoficial', 'Mugiwaras Oficial', 'https://mugiwarasoficial.org', Tags.Media.Manhwa, Tags.Media.Manhua, Tags.Media.Manga, Tags.Language.Portuguese, Tags.Source.Aggregator, Tags.Accessibility.RegionLocked);
    }

    public override get Icon() {
        return icon;
    }
}