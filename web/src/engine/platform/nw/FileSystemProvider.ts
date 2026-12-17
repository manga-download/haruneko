import type * as NodeFS from 'node:fs';
import type * as NodePath from 'node:path';
import type { FileSystemProvider } from '../FileSystemProviderCommon';
import { GetPathLimitForPlatform } from '../FileSystemProviderCommon';

export default class FileSystemProviderNW implements FileSystemProvider {

    // NW.js exposes the Node.js modules directly within the page context
    private get Fs(): typeof NodeFS {
        return globalThis['require']('fs');
    }

    private get Path(): typeof NodePath {
        return globalThis['require']('path');
    }

    public PickDirectory(startIn?: string): Promise<string | undefined> {
        return new Promise(resolve => {
            const input = document.createElement('input');
            input.type = 'file';
            input.setAttribute('nwdirectory', '');
            if(startIn) {
                input.setAttribute('nwworkingdir', startIn);
            }
            input.addEventListener('change', () => resolve((input.files?.[0] as File & { path?: string })?.path || undefined), { once: true });
            input.addEventListener('cancel', () => resolve(undefined), { once: true });
            input.click();
        });
    }

    public async JoinPath(...segments: string[]): Promise<string> {
        return this.Path.join(...segments);
    }

    public async GetPathLimit(): Promise<number> {
        return GetPathLimitForPlatform(globalThis.process.platform);
    }

    public async ValidatePathLength(...segments: string[]): Promise<boolean> {
        const path = await this.JoinPath(...segments);
        // The limit includes the terminating null character
        return path.length < await this.GetPathLimit();
    }

    public async CreateDirectory(path: string): Promise<void> {
        await this.Fs.promises.mkdir(path, { recursive: true });
    }

    public async IsDirectoryWritable(path: string): Promise<boolean> {
        try {
            await this.Fs.promises.access(path, this.Fs.constants.W_OK);
            return (await this.Fs.promises.stat(path)).isDirectory();
        } catch {
            return false;
        }
    }

    public async WriteFile(path: string, data: Uint8Array): Promise<void> {
        await this.Fs.promises.writeFile(path, data);
    }
}
