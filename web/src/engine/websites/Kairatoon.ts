import { Tags } from '../Tags';
import icon from './Kairatoon.webp';
import { KairatoonBase } from './templates/KairatoonBase';

export default class extends KairatoonBase {

    public constructor() {
        super('kairatoon', 'Kairatoon', 'https://kairatoon.net', Tags.Media.Manhua, Tags.Media.Manhwa, Tags.Language.Turkish, Tags.Source.Aggregator);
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
                const normalized = value
                    .replace(/https?:\/\/(?:www\.)?cdn\.kairatoon\.com\//gi, 'https://cdn.kairatoon.net/')
                    .replace(/https?:\/\/(?:www\.)?kairatoon\.com\//gi, 'https://kairatoon.net/');
                return new URL(normalized);
            }
            if (url.hostname.includes('cdn.') && path.startsWith('/cdn-cgi/image/')) {
                path = path.slice(path.lastIndexOf('/') + 1);
            }
        }
        path = decodeURIComponent(path.replace(/^\/(?:(?:api\/files|media|cdn)\/)?/, ''));
        const filename = path.slice(path.lastIndexOf('/') + 1);
        const useFilesAPI = /^(p25_|chap-|edit-sub-)/.test(filename)
            || filename.includes('-bolum-') && filename.includes('-sayfa-');
        if (useFilesAPI) return new URL(`/api/files/${encodeURIComponent(path)}`, this.URI);
        return new URL(`https://cdn.${this.URI.hostname}/${path}`);
    }
}