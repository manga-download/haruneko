import { TestFixture } from '../../../test/WebsitesFixture';

new TestFixture({
    plugin: {
        id: 'truyentranhdammy',
        title: 'Truyện Nhà Meo'
    },
    container: {
        url: 'https://meomeoteam.site/manga/du-dich-tham-nhap/',
        id: JSON.stringify({ post: '10506', slug: '/manga/du-dich-tham-nhap/' }),
        title: 'Dụ Địch Thâm Nhập'
    },
    child: {
        id: '/manga/du-dich-tham-nhap/chapter-4/',
        title: 'Chapter 4'
    },
    entry: {
        index: 0,
        size: 261_416,
        type: 'image/jpeg'
    }
}).AssertWebsite();