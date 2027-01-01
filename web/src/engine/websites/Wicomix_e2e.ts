import { TestFixture } from '../../../test/WebsitesFixture';

new TestFixture({
    plugin: {
        id: 'wicomix',
        title: 'Wicomix'
    }, //website api may not find this serie if you dont have a ptbr ip
    container: {
        url: 'https://loobyt.org/manga/despertar-em-tempo-integral',
        id: 'despertar-em-tempo-integral',
        title: 'Despertar em Tempo Integral'
    },
    child: {
        id: '7a39ec09-0caf-4bcb-9ff3-2c82fed6bc58',
        title: 'Capítulo 1'
    },
    entry: {
        index: 1,
        size: 877_178,
        type: 'image/webp'
    }
}).AssertWebsite();