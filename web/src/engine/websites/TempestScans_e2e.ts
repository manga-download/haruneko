import { TestFixture } from '../../../test/WebsitesFixture';

new TestFixture({
    plugin: {
        id: 'tempestscans',
        title: 'Tempest Scans'
    },
    container: {
        url: 'https://mangatempest.com/manga/yalniz-yukselis',
        id: 'yalniz-yukselis',
        title: 'Yalnız Yükseliş'
    },
    child: {
        id: '1891/200',
        title: 'Bölüm 200',
        timeout: 20_000
    },
    entry: {
        index: 0,
        size: 62_806,
        type: 'image/webp'
    }
}).AssertWebsite();