import { TestFixture } from '../../../test/WebsitesFixture';

new TestFixture({
    plugin: {
        id: 'rumanhua',
        title: 'RuManhua'
    },
    container: {
        url: 'https://rumanhua2.com/IVpdZVq/',
        id: 'IVpdZVq',
        title: '纯情丫头火辣辣'
    },
    child: {
        id: '/IVpdZVq/IWKXKKq.html',
        title: '第1话'
    },
    entry: {
        index: 1,
        size: 138_354,
        type: 'image/jpeg'
    }
}).AssertWebsite();