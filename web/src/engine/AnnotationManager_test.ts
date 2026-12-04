import { describe, it, expect } from 'vitest';
import type { StorageController } from './StorageController';
import { AnnotationManager, GlobalAnnotationKeys, type AnnotationChangedEventData } from './AnnotationManager';
import { MediaChecksum } from './providers/MediaPlugin';

class MemoryStorage {
    public readonly Data = new Map<string, Map<string, unknown>>();
    public Saves = 0;
    private Bucket(store: string) {
        if(!this.Data.has(store)) this.Data.set(store, new Map());
        return this.Data.get(store);
    }
    public async LoadPersistent<T>(store: string, key?: string): Promise<T> {
        const bucket = this.Bucket(store);
        return structuredClone(key ? bucket.get(key) : [ ...bucket.values() ]) as T;
    }
    public async SavePersistent<T>(value: T, store: string, key: string): Promise<void> {
        this.Saves++;
        this.Bucket(store).set(key, structuredClone(value));
    }
    public async RemovePersistent(store: string, ...keys: string[]): Promise<void> {
        keys.forEach(key => this.Bucket(store).delete(key));
    }
}

const website = new MediaChecksum(null, 'website', 'Website');
const manga = new MediaChecksum(website, 'manga-1', 'Manga');
const chapter = (id: string, title = id) => new MediaChecksum(manga, id, title);

function CreateTestee(storage = new MemoryStorage()) {
    return { storage, testee: new AnnotationManager(storage as unknown as StorageController) };
}

describe('AnnotationManager', () => {

    describe('Get', () => {

        it('Should return undefined for media without annotations', async () => {
            const { testee } = CreateTestee();
            expect(await testee.Get(chapter('c1'), GlobalAnnotationKeys.Downloaded)).toBeUndefined();
            expect(await testee.GetAll(chapter('c1'))).toEqual([]);
        });

        it('Should find media by title when the identifier changed', async () => {
            const { testee } = CreateTestee();
            await testee.Set(1, chapter('old-id', 'Ch. 5'), GlobalAnnotationKeys.Downloaded);
            expect(await testee.Get(chapter('new-id', 'Ch. 5'), GlobalAnnotationKeys.Downloaded)).toBe(1);
        });
    });

    describe('Set', () => {

        it('Should keep several categories per media', async () => {
            const { testee } = CreateTestee();
            const c1 = chapter('c1');
            await testee.Set(123, c1, GlobalAnnotationKeys.Downloaded);
            await testee.Set({ page: 3 }, c1, 'frontend-classic-viewprogress');
            expect(await testee.Get(c1, GlobalAnnotationKeys.Downloaded)).toBe(123);
            expect(await testee.Get(c1, 'frontend-classic-viewprogress')).toEqual({ page: 3 });
            expect((await testee.GetAll(c1)).map(annotation => annotation.Category).sort()).toEqual([ 'downloaded', 'frontend-classic-viewprogress' ]);
        });

        it('Should persist and be loaded again on next startup', async () => {
            const { storage, testee } = CreateTestee();
            await testee.Set(7, chapter('c1'), GlobalAnnotationKeys.Downloaded);
            await testee.Set(8, chapter('c2'), GlobalAnnotationKeys.Downloaded);
            expect([ ...storage.Data.get('Annotations').keys() ]).toEqual([ chapter('c1').Identifier, chapter('c2').Identifier ]);

            const { testee: restarted } = CreateTestee(storage);
            await restarted.Load();
            expect(await restarted.Get(chapter('c2'), GlobalAnnotationKeys.Downloaded)).toBe(8);
            expect(await restarted.Get(chapter('c3'), GlobalAnnotationKeys.Downloaded)).toBeUndefined();
        });

        it('Should move annotations to the new identifier when a media was renamed by the website', async () => {
            const { storage, testee } = CreateTestee();
            await testee.Set(1, chapter('old-id', 'Ch. 5'), GlobalAnnotationKeys.Downloaded);
            await testee.Set(2, chapter('new-id', 'Ch. 5'), GlobalAnnotationKeys.Downloaded);
            expect([ ...storage.Data.get('Annotations').keys() ]).toEqual([ chapter('new-id', 'Ch. 5').Identifier ]);
            expect(await testee.Get(chapter('new-id', 'Ch. 5'), GlobalAnnotationKeys.Downloaded)).toBe(2);
        });

        it('Should not lose changes made at the same time', async () => {
            const { storage, testee } = CreateTestee();
            await Promise.all([ 'a', 'b', 'c', 'd' ].map(id => testee.Set(true, chapter(id), GlobalAnnotationKeys.Downloaded)));
            expect(storage.Data.get('Annotations').size).toBe(4);
            expect((await testee.GetByCategory(GlobalAnnotationKeys.Downloaded)).length).toBe(4);
        });
    });

    describe('GetByCategory', () => {

        it('Should list all media with a given category', async () => {
            const { testee } = CreateTestee();
            await testee.Set(true, chapter('c1'), GlobalAnnotationKeys.Bookmark);
            await testee.Set(1, chapter('c2'), GlobalAnnotationKeys.Downloaded);
            await testee.Set(2, chapter('c3'), GlobalAnnotationKeys.Downloaded);
            const actual = await testee.GetByCategory(GlobalAnnotationKeys.Downloaded);
            expect(actual.map(annotation => annotation.Value)).toEqual([ 1, 2 ]);
        });
    });

    describe('Remove', () => {

        it('Should remove a single category and delete the record when empty', async () => {
            const { storage, testee } = CreateTestee();
            const c1 = chapter('c1');
            await testee.Set(1, c1, GlobalAnnotationKeys.Downloaded);
            await testee.Set(true, c1, GlobalAnnotationKeys.Bookmark);
            await testee.Remove(c1, GlobalAnnotationKeys.Downloaded);
            expect(await testee.Get(c1, GlobalAnnotationKeys.Downloaded)).toBeUndefined();
            expect(await testee.Get(c1, GlobalAnnotationKeys.Bookmark)).toBe(true);
            await testee.Remove(c1, GlobalAnnotationKeys.Bookmark);
            expect(storage.Data.get('Annotations').size).toBe(0);
            expect(await testee.GetByCategory(GlobalAnnotationKeys.Bookmark)).toEqual([]);
        });
    });

    describe('AnnotationChangedEventChannel', () => {

        it('Should notify subscribers about set and removed annotations', async () => {
            const { testee } = CreateTestee();
            const events: AnnotationChangedEventData[] = [];
            testee.AnnotationChangedEventChannel.Subscribe(data => events.push(data));
            const c1 = chapter('c1');
            await testee.Set(5, c1, GlobalAnnotationKeys.Downloaded);
            await testee.Remove(c1, GlobalAnnotationKeys.Downloaded);
            await testee.Remove(c1, GlobalAnnotationKeys.Downloaded);
            expect(events).toEqual([
                { Checksum: c1, Category: 'downloaded', Value: 5 },
                { Checksum: c1, Category: 'downloaded', Value: undefined },
            ]);
        });
    });
});
