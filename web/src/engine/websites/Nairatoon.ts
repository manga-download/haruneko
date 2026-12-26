import { Tags } from '../Tags';
import icon from './Nairatoon.webp';
import { KairatoonBase } from './templates/KairatoonBase';

export default class extends KairatoonBase {

    public constructor() {
        super('nairatoon', 'Nairatoon', 'https://nairatoon.com', Tags.Media.Manhua, Tags.Media.Manhwa, Tags.Language.Turkish, Tags.Source.Aggregator);
    }

    public override get Icon() {
        return icon;
    }

    protected override GetPageURL(page: string): URL {
        const value = page.trim();
        let path = value.split(/[?#]/, 1)[0];
        if (value.startsWith('http://') || value.startsWith('https://')) {
            const url = new URL(value);
            path = url.pathname;
            if (!/^\/(api\/files|media|cdn)\//.test(path) && !url.hostname.includes('cdn.')) {
                return new URL(value);
            }
            if (url.hostname.includes('cdn.') && path.startsWith('/cdn-cgi/image/')) {
                path = path.slice(path.lastIndexOf('/') + 1);
            }
        }
        path = decodeURIComponent(path.replace(/^\/(?:(?:api\/files|media|cdn)\/)?/, ''));
        if (path.startsWith('p25_')) return new URL(`/api/files/${encodeURIComponent(path)}`, this.URI);
        const encodedPath = path.split('/').filter(Boolean).map(encodeURIComponent).join('/');
        return new URL(`https://cdn.nairatoon.com/${encodedPath}`);
    }
}
