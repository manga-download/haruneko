import { TestFixture } from '../../../test/WebsitesFixture';

new TestFixture({
    plugin: {
        id: 'softkomik',
        title: 'Softkomik'
    },
    container: {
        url: 'https://softkomik.app/black-abyss-at-dawn-bahasa-indonesia',
        id: 'black-abyss-at-dawn-bahasa-indonesia',
        title: 'Black Abyss at Dawn'
    },
    child: {
        id: '/black-abyss-at-dawn-bahasa-indonesia/chapter/001',
        title: 'Chapter 1'
    },
    entry: {
        index: 141,
        size: 64_888,
        type: 'image/jpeg'
    }
}).AssertWebsite();