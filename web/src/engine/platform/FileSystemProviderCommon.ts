/**
 * Abstraction of the native file system access (as opposed to the FileAPI which does not expose absolute paths).
 */
export interface FileSystemProvider {

    /**
     * Let the user pick a directory and get its absolute path.
     * @returns The absolute path, or `undefined` when the user canceled the selection
     */
    PickDirectory(startIn?: string): Promise<string | undefined>;

    /**
     * Join the given path {@link segments} using the path separator of the current OS.
     * The segments are used as they are, they have to be sanitized beforehand (e.g., `SanitizeFileName`).
     */
    JoinPath(...segments: string[]): Promise<string>;

    /**
     * Get the maximum length of an absolute path supported by the current OS.
     */
    GetPathLimit(): Promise<number>;

    /**
     * Check if the path created from the given {@link segments} is within the limit of the current OS.
     */
    ValidatePathLength(...segments: string[]): Promise<boolean>;

    /**
     * Create the directory (including all missing parent directories) if it does not exist yet.
     */
    CreateDirectory(path: string): Promise<void>;

    /**
     * Check if the directory exists and is writable.
     */
    IsDirectoryWritable(path: string): Promise<boolean>;

    /**
     * Write the {@link data} to the file at {@link path}, an existing file will be overwritten.
     */
    WriteFile(path: string, data: Uint8Array): Promise<void>;
}

/**
 * Path limits of the supported operating systems (including the terminating null character).
 * - Windows: `MAX_PATH` (260)
 * - MacOS: `PATH_MAX` (1024)
 * - Linux: `PATH_MAX` (4096)
 */
export const PathLimit = {
    Windows: 260,
    MacOS: 1024,
    Linux: 4096,
} as const;

export function GetPathLimitForPlatform(platform: string): number {
    switch(platform) {
        case 'win32':
        case 'windows':
            return PathLimit.Windows;
        case 'darwin':
            return PathLimit.MacOS;
        default:
            return PathLimit.Linux;
    }
}
