import { TestFixture } from '../../../test/WebsitesFixture';

new TestFixture({
    plugin: {
        id: 'rawkuma',
        title: 'Rawkuma'
    },
    container: {
        url: 'https://rawkuma.net/series/jujutsu-kaisen',
        id: '/series/jujutsu-kaisen',
        title: 'Jujutsu Kaisen'
    },
    child: {
        id: '/series/jujutsu-kaisen/chapter/1',
        title: 'Chapter 1',
    },
    entry: {
        index: 0,
        size: 158_262,
        type: 'image/jpeg'
    }
}).AssertWebsite();