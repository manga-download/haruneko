import { TestFixture } from '../../../test/WebsitesFixture';

new TestFixture({
    plugin: {
        id: 'nairatoon',
        title: 'Nairatoon'
    },
    container: {
        url: 'https://nairatoon.com/webtoon/30-numara',
        id: '/webtoon/30-numara',
        title: '30 Numara'
    },
    child: {
        id: '/webtoon/30-numara/bolum-1',
        title: 'Bölüm 1'
    },
    entry: {
        index: 1,
        size: 63_780,
        type: 'image/webp'
    }
}).AssertWebsite();