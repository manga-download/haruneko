import { TestFixture } from '../../../test/WebsitesFixture';

// CASE: Chapter (English)
new TestFixture({
    plugin: {
        id: 'mangafire',
        title: 'MangaFire'
    },
    container: {
        url: 'https://mangafire.to/title/4mx-vagabondd',
        id: '4mx',
        title: 'Vagabond',
        timeout: 10_000
    },
    child: {
        id: 'chapters/zjw40j',
        title: 'Ch. 25 Chaos at the Yoshioka School (official) (en)'
    },
    entry: {
        index: 2,
        size: 863_103,
        type: 'image/jpeg'
    }
}).AssertWebsite();

// CASE: Chapter (Japanese)
new TestFixture({
    plugin: {
        id: 'mangafire',
        title: 'MangaFire'
    },
    container: {
        url: 'https://mangafire.to/title/4mx-vagabondd',
        id: '4mx',
        title: 'Vagabond',
        timeout: 10_000
    },
    child: {
        id: 'chapters/j9315v',
        title: 'Ch. 25 吉岡騒然 (unofficial) (ja)'
    },
    entry: {
        index: 0,
        size: 289_836,
        type: 'image/jpeg'
    }
}).AssertWebsite();

// CASE: Volume (English)
new TestFixture({
    plugin: {
        id: 'mangafire',
        title: 'MangaFire'
    },
    container: {
        url: 'https://mangafire.to/title/4mx-vagabondd',
        id: '4mx',
        title: 'Vagabond',
        timeout: 10_000
    },
    child: {
        id: 'volumes/dlrme',
        title: 'Vol. 10 (en)'
    },
    entry: {
        index: 2,
        size: 691_617,
        type: 'image/jpeg'
    }
}).AssertWebsite();

// CASE: Volume (Japanese)
new TestFixture({
    plugin: {
        id: 'mangafire',
        title: 'MangaFire'
    },
    container: {
        url: 'https://mangafire.to/title/4mx-vagabondd',
        id: '4mx',
        title: 'Vagabond',
        timeout: 10_000
    },
    child: {
        id: 'volumes/mjz6q',
        title: 'Vol. 10 (ja)'
    },
    entry: {
        index: 2,
        size: 112_036,
        type: 'image/jpeg'
    }
}).AssertWebsite();