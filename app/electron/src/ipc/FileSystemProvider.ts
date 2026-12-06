import { dialog } from 'electron';
import { constants } from 'node:fs';
import { access, mkdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { IPC } from './InterProcessCommunication';
import { Channels } from './InterProcessCommunicationChannels';

const PathLimits: Record<string, number> = {
    win32: 260,
    darwin: 1024,
};

export class FileSystemProvider {

    constructor (private readonly ipc: IPC) {
        this.ipc.Handle(Channels.FileSystemProvider.PickDirectory, this.PickDirectory.bind(this));
        this.ipc.Handle(Channels.FileSystemProvider.JoinPath, this.JoinPath.bind(this));
        this.ipc.Handle(Channels.FileSystemProvider.GetPathLimit, this.GetPathLimit.bind(this));
        this.ipc.Handle(Channels.FileSystemProvider.CreateDirectory, this.CreateDirectory.bind(this));
        this.ipc.Handle(Channels.FileSystemProvider.IsDirectoryWritable, this.IsDirectoryWritable.bind(this));
        this.ipc.Handle(Channels.FileSystemProvider.WriteFile, this.WriteFile.bind(this));
    }

    private async PickDirectory(startIn?: string): Promise<string | undefined> {
        const result = await dialog.showOpenDialog({ defaultPath: startIn, properties: [ 'openDirectory', 'createDirectory' ] });
        return result.canceled ? undefined : result.filePaths[0];
    }

    private async JoinPath(segments: string[]): Promise<string> {
        return join(...segments);
    }

    private async GetPathLimit(): Promise<number> {
        return PathLimits[process.platform] ?? 4096;
    }

    private async CreateDirectory(path: string): Promise<void> {
        await mkdir(path, { recursive: true });
    }

    private async IsDirectoryWritable(path: string): Promise<boolean> {
        try {
            await access(path, constants.W_OK);
            return (await stat(path)).isDirectory();
        } catch {
            return false;
        }
    }

    private async WriteFile(path: string, data: Uint8Array): Promise<void> {
        await writeFile(path, data);
    }
}
