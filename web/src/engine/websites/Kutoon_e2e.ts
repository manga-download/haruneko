import { TestFixture } from '../../../test/WebsitesFixture';

new TestFixture({
    plugin: {
        id: 'favcomic',
        title: 'Kutoon'
    },
    container: {
        url: 'https://www.kutoon.com/comic/aoashi',
        id: '/comic/aoashi',
        title: '青色芦苇',
    },
    child: {
        id: '/comic/aoashi/1',
        title: '第01话'
    },
    entry: {
        index: 0,
        size: 127_042,
        type: 'image/webp'
    }
}).AssertWebsite();