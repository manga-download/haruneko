import type { FileSystemProvider } from '../FileSystemProviderCommon';
import { GetIPC } from './InterProcessCommunication';
import { Channels } from '../../../../../app/electron/src/ipc/InterProcessCommunicationChannels';

export default class FileSystemProviderElectron implements FileSystemProvider {

    private readonly ipc = GetIPC();

    public PickDirectory(startIn?: string): Promise<string | undefined> {
        return this.ipc.Invoke(Channels.FileSystemProvider.PickDirectory, startIn);
    }

    public JoinPath(...segments: string[]): Promise<string> {
        return this.ipc.Invoke(Channels.FileSystemProvider.JoinPath, segments);
    }

    public GetPathLimit(): Promise<number> {
        return this.ipc.Invoke(Channels.FileSystemProvider.GetPathLimit);
    }

    public async ValidatePathLength(...segments: string[]): Promise<boolean> {
        const path = await this.JoinPath(...segments);
        // The limit includes the terminating null character
        return path.length < await this.GetPathLimit();
    }

    public CreateDirectory(path: string): Promise<void> {
        return this.ipc.Invoke(Channels.FileSystemProvider.CreateDirectory, path);
    }

    public IsDirectoryWritable(path: string): Promise<boolean> {
        return this.ipc.Invoke(Channels.FileSystemProvider.IsDirectoryWritable, path);
    }

    public WriteFile(path: string, data: Uint8Array): Promise<void> {
        return this.ipc.Invoke(Channels.FileSystemProvider.WriteFile, path, data);
    }
}
