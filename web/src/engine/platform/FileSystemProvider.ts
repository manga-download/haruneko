import type { FileSystemProvider } from './FileSystemProviderCommon';
import { Runtime } from './PlatformInfo';
import { PlatformInstanceActivator } from './PlatformInstanceActivator';
import NodeWebkitFileSystemProvider from './nw/FileSystemProvider';
import ElectronFileSystemProvider from './electron/FileSystemProvider';

let instance: FileSystemProvider;

export function SetupFileSystemProvider() {
    instance = new PlatformInstanceActivator<FileSystemProvider>()
        .Configure(Runtime.NodeWebkit, () => new NodeWebkitFileSystemProvider())
        .Configure(Runtime.Electron, () => new ElectronFileSystemProvider())
        .Create();
}

/** {@inheritDoc FileSystemProvider.PickDirectory} @see {@link FileSystemProvider.PickDirectory} */
export const PickDirectory: typeof instance.PickDirectory = (startIn) => instance.PickDirectory(startIn);
/** {@inheritDoc FileSystemProvider.JoinPath} @see {@link FileSystemProvider.JoinPath} */
export const JoinPath: typeof instance.JoinPath = (...segments) => instance.JoinPath(...segments);
/** {@inheritDoc FileSystemProvider.GetPathLimit} @see {@link FileSystemProvider.GetPathLimit} */
export const GetPathLimit: typeof instance.GetPathLimit = () => instance.GetPathLimit();
/** {@inheritDoc FileSystemProvider.ValidatePathLength} @see {@link FileSystemProvider.ValidatePathLength} */
export const ValidatePathLength: typeof instance.ValidatePathLength = (...segments) => instance.ValidatePathLength(...segments);
/** {@inheritDoc FileSystemProvider.CreateDirectory} @see {@link FileSystemProvider.CreateDirectory} */
export const CreateDirectory: typeof instance.CreateDirectory = (path) => instance.CreateDirectory(path);
/** {@inheritDoc FileSystemProvider.IsDirectoryWritable} @see {@link FileSystemProvider.IsDirectoryWritable} */
export const IsDirectoryWritable: typeof instance.IsDirectoryWritable = (path) => instance.IsDirectoryWritable(path);
/** {@inheritDoc FileSystemProvider.WriteFile} @see {@link FileSystemProvider.WriteFile} */
export const WriteFile: typeof instance.WriteFile = (path, data) => instance.WriteFile(path, data);
