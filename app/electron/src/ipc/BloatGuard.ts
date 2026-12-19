import type { WebContents } from 'electron';
import type { IPC } from './InterProcessCommunication';
import { Channels } from './InterProcessCommunicationChannels';

export class BloatGuard {

    constructor (private readonly ipc: IPC, private readonly webContents: WebContents) {
        this.ipc.Handle(Channels.BloatGuard.Initialize, this.Initialize.bind(this));
    }

    private async Initialize(patterns: string[]): Promise<void> {
        const session = this.webContents.session;
        if (session.protocol.isProtocolHandled('https')) return;
        const matches = patterns.map((pattern) => new URLPattern(pattern));
        session.protocol.handle('https', request => {
            try {
                if (matches.some(match => match.test(request.url))) {
                    return session
                        .fetch(request, { method: 'HEAD', bypassCustomProtocolHandlers: true })
                        .then(response => new Response(null, response)); // TODO: Fix Content-Length headers matching body
                } else {
                    return session.fetch(request, { bypassCustomProtocolHandlers: true });
                }
            } catch {
                return new Response(null, { status: 400 });
            }
        });
    }
}