import { TestFixture } from '../../../test/WebsitesFixture';

new TestFixture({
    plugin: {
        id: 'luvyaa',
        title: 'Luvyaa'
    },
    container: {
        url: 'https://v7.luvyaa.co/komik/GiYvUCD9JYgHpqXrDKS5',
        id: 'GiYvUCD9JYgHpqXrDKS5',
        title: `Today's Han Yoil is a Woman`
    },
    child: {
        id: 'sQep2a4kvMuloPj5fCiR',
        title: 'Chapter 66',
    },
    entry: {
        index: 2,
        size: 1_784_011,
        type: 'image/png'
    }
}).AssertWebsite();