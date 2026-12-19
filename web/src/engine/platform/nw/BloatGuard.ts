import type { IBloatGuard } from '../BloatGuard';

export default class implements IBloatGuard {

    constructor(private readonly patterns: Array<string>) {}

    public async Initialize(): Promise<void> {
        await chrome.declarativeNetRequest.updateDynamicRules({
            removeRuleIds: await chrome.declarativeNetRequest.getDynamicRules().then(rules => rules.map(({ id }) => id)),
            addRules: this.patterns.map((pattern, index) => ({
                id: index + 100001,
                condition: { urlFilter: pattern, resourceTypes: ['main_frame', 'sub_frame', 'image', 'script', 'xmlhttprequest'] },
                // TODO: Detect source header similar to Electorn solution, 'application/octet-stream' => Fires download dialog
                action: { type: 'redirect', redirect: { url: 'data:text/plain;base64,' } },
            })),
        });
    }
}