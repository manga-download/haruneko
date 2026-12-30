import { TestFixture } from '../../../test/WebsitesFixture';

new TestFixture({
    plugin: {
        id: 'dilar',
        title: 'Dilar'
    },
    container: {
        url: 'https://dilar.tube/series/11089/the-regressed-villainess-makes-a-vow-of-chastity',
        id: '11089',
        title: 'The Regressed Villainess Makes a Vow of Chastity'
    },
    child: {
        id: '127692',
        title: '1.00 [اوشن 🌊]',
        timeout: 30_000
    },
    entry: {
        index: 1,
        size: 362_614,
        type: 'image/webp'
    }
}).AssertWebsite();