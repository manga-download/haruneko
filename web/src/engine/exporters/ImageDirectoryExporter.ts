import { MangaExporter } from './MangaExporter';
import { SanitizeFileName } from '../StorageController';
import { CreateDirectory, JoinPath } from '../platform/FileSystemProvider';
import { TaskPool, Priority } from '../taskpool/TaskPool';

export class ImageDirectoryExporter extends MangaExporter {

    public override async Export(sourceFileList: Map<number, string>, targetDirectory: string, chapterTitle: string, _mangaTitle?: string): Promise<void> {
        const taskPool = new TaskPool(8);
        const digits = sourceFileList.size.toString().length;
        const directory = await JoinPath(targetDirectory, SanitizeFileName(chapterTitle));
        await CreateDirectory(directory);

        // TODO: delete all existing entries?
        const promises = [...sourceFileList].map(([ index, tempfile ]) => taskPool.Add(async () => {
            const { name, data } = await super.ReadTempImageData(tempfile, index, digits);
            const file = await JoinPath(directory, name);
            await super.WriteBlob(file, data);
        }, Priority.Normal));

        await Promise.all(promises);
    }
}