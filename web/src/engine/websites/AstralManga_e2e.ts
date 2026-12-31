import { TestFixture } from '../../../test/WebsitesFixture';

new TestFixture({
    plugin: {
        id: 'astralmanga',
        title: 'AstralManga'
    },
    container: {
        url: 'https://astral-manga.fr/manga/b5fcc9e1-e069-412a-9eb2-dea9b8d6f08f',
        id: 'b5fcc9e1-e069-412a-9eb2-dea9b8d6f08f',
        title: 'Wind Breaker'
    },
    child: {
        id: 'ccdaf030-05ea-4a56-9e4b-31562fa665e3',
        title: 'Chapitre 66 Épisode spécial'
    },
    entry: {
        index: 1,
        size: 472_997,
        type: 'image/jpeg'
    }
}).AssertWebsite();