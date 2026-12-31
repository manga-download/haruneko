import PDFDocument from 'pdfkit';
import { MangaExporter } from './MangaExporter';
import { SanitizeFileName } from '../StorageController';
import { JoinPath } from '../platform/FileSystemProvider';
import { Priority, TaskPool } from '../taskpool/TaskPool';
import { ConvertBitmap } from '../transformers/ImageConverter';

const pdfImageFormats = [ 'image/png', 'image/jpeg' ];
const pageWidth = 2400; // (W)QUXGA - Portrait

export class PortableDocumentFormatExporter extends MangaExporter {

    private async PrepareImages(sourceFileList: Map<number, string>) {
        const taskPool = new TaskPool(8);
        const digits = sourceFileList.size.toString().length;
        const promises = new Array(sourceFileList.size).fill(null).map((_, index) => taskPool.Add(async () => {
            const { data } = await super.ReadTempImageData(sourceFileList.get(index), index, digits);
            const bitmap = await createImageBitmap(data);
            try {
                return {
                    width: bitmap.width,
                    height: bitmap.height,
                    // Conversion of unsupported images via jsPDF is slow and produces a large PDF => Using own implementation of image conversion
                    data: pdfImageFormats.includes(data.type) ? data : await ConvertBitmap(bitmap, 'image/jpeg', 0.95)
                };
            } finally {
                bitmap.close();
            }
        }, Priority.Normal));
        return Promise.all(promises);
    }

    public override async Export(sourceFileList: Map<number, string>, targetDirectory: string, chapterTitle: string, _mangaTitle?: string): Promise<void> {
        const file = await JoinPath(targetDirectory, SanitizeFileName(chapterTitle + '.pdf'));
        const chunks: Uint8Array<ArrayBuffer>[] = [];
        const pdf = new PDFDocument({
            autoFirstPage: false,
            compress: false,
            margin: 0,
        });
        const finished = new Promise<void>((resolve, reject) => {
            pdf.on('data', (bytes: Uint8Array<ArrayBuffer>) => chunks.push(bytes));
            pdf.once('error', reject);
            pdf.once('end', resolve);
        });

        for(const { width, height, data } of await this.PrepareImages(sourceFileList)) {
            const pageHeight = height * pageWidth / width;
            pdf.addPage({
                size: [ pageWidth, pageHeight ],
                margin: 0,
            }).image(await data.arrayBuffer(), {
                fit: [ pageWidth, pageHeight ],
                valign: 'center',
                align: 'center',
            });
        }

        pdf.end();
        await finished;
        await super.WriteBlob(file, new Blob(chunks, { type: 'application/pdf' }));
    }
}