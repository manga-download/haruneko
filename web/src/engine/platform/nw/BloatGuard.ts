import type { IBloatGuard } from '../BloatGuard';

export default class implements IBloatGuard {

    constructor(private readonly patterns: Array<string>) {}

    private BlockRequests() {
        return {
            cancel: true
        };
    }

    public async Initialize(): Promise<void> {
        await chrome.declarativeNetRequest.updateDynamicRules({
            addRules: this.patterns.map((pattern, index) => ({
                id: index + 1000001,
                condition: { urlFilter: pattern, resourceTypes: ['main_frame', 'sub_frame'] },
                action: { type: 'redirect', redirect: { url: 'data:application/octet-stream;base64,' } }
            }))
        });
        /*
        if (!chrome.webRequest.onBeforeSendHeaders.hasListener(this.BlockRequests)) {
            chrome.webRequest.onBeforeSendHeaders.addListener(this.BlockRequests, { urls: this.patterns }, [ 'blocking' ]);
        }
        */
    }
}