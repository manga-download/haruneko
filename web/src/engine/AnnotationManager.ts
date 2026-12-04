import { Store, type StorageController } from './StorageController';
import { Observable } from './Observable';
import type { MediaChecksum } from './providers/MediaPlugin';

/*
// Use Case 01: Get annotations for specific media
const myMedia;
myMedia.Annotations // => list of all annotations
myMedia.Annotations.filter(a => a.Key === GlobalAnnotationKeys.Bookmark)

// Use Case 02: Get all media with specific annotations

// Use Case 03: Use Annotations for Bookmarks

// Use Case 04: Use Annotations for (Download) Status

// Use Case 05: Use Annotations for Viewed Status
*/

export class Annotation<C extends string, V extends JSONElement> {
    constructor(public readonly Checksum: MediaChecksum, public readonly Category: C, public readonly Value: V) {}
}

export enum GlobalAnnotationKeys {
    Bookmark = 'bookmark',
    /** Media was downloaded completely, value is the timestamp (ms) of the completion */
    Downloaded = 'downloaded',
};

export const enum FrontendAnnotationKeys {
    Viewed = 'frontend-classic-viewprogress',
};

/**
 * The persisted representation of all annotations for a single media, stored with {@link MediaChecksum.Identifier} as key.
 */
type AnnotationRecord = {
    readonly Checksum: { readonly Identifier: string, readonly Title: string },
    readonly Annotations: Record<string, JSONElement>,
};

export type AnnotationChangedEventData = {
    readonly Checksum: MediaChecksum;
    readonly Category: string;
    /** The new value of the annotation, `undefined` when the annotation was removed */
    readonly Value: JSONElement | undefined;
};

export class AnnotationManager {

    /** Occurs whenever an annotation was set or removed */
    public readonly AnnotationChangedEventChannel = new Observable<AnnotationChangedEventData, this>(null, this);

    /** checksum identifier to category to annotation */
    private readonly lookupAnnotationsByMediaChecksum = new Map<string, Record<string, Annotation<string, JSONElement>>>();
    /** checksum title to checksum identifier (fallback when a website changed the identifier of a media) */
    private readonly lookupMediaChecksumByTitle = new Map<string, string>();
    /** category to checksum identifier to annotation */
    private readonly lookupAnnotationsByCategory = new Map<string, Record<string, Annotation<string, JSONElement>>>();

    private loading: Promise<void>;
    /** All changes are applied one after another, so concurrent changes of the same media do not overwrite each other */
    private pending: Promise<void> = Promise.resolve();

    constructor(private readonly storage: StorageController) {}

    /**
     * Load all annotations from the persistent storage (once).
     * Invoked on startup, but may be called any time to ensure the annotations are available.
     */
    public async Load(): Promise<void> {
        this.loading ??= this.storage.LoadPersistent<AnnotationRecord[]>(Store.Annotations).then(records => {
            for(const record of records ?? []) {
                const checksum = record.Checksum as MediaChecksum;
                for(const category in record.Annotations) {
                    this.Register(new Annotation(checksum, category, record.Annotations[category]));
                }
            }
        }).catch(error => {
            console.warn('Failed to load annotations:', error);
        });
        return this.loading;
    }

    private Register(annotation: Annotation<string, JSONElement>): void {
        const { Checksum: checksum, Category: category } = annotation;
        const byMedia = this.lookupAnnotationsByMediaChecksum.get(checksum.Identifier) ?? {};
        byMedia[category] = annotation;
        this.lookupAnnotationsByMediaChecksum.set(checksum.Identifier, byMedia);
        this.lookupMediaChecksumByTitle.set(checksum.Title, checksum.Identifier);
        const byCategory = this.lookupAnnotationsByCategory.get(category) ?? {};
        byCategory[checksum.Identifier] = annotation;
        this.lookupAnnotationsByCategory.set(category, byCategory);
    }

    private Unregister(identifier: string, category: string): void {
        const byMedia = this.lookupAnnotationsByMediaChecksum.get(identifier);
        if(byMedia) {
            delete byMedia[category];
            if(Object.keys(byMedia).length === 0) {
                this.lookupAnnotationsByMediaChecksum.delete(identifier);
            }
        }
        const byCategory = this.lookupAnnotationsByCategory.get(category);
        if(byCategory) {
            delete byCategory[identifier];
        }
    }

    /**
     * Find the identifier under which the annotations for the given {@link checksum} are stored.
     * Falls back to the title checksum, in case a website changed the identifier of the media.
     */
    private Resolve(checksum: MediaChecksum): string | undefined {
        if(this.lookupAnnotationsByMediaChecksum.has(checksum.Identifier)) {
            return checksum.Identifier;
        }
        const identifier = this.lookupMediaChecksumByTitle.get(checksum.Title);
        return this.lookupAnnotationsByMediaChecksum.has(identifier) ? identifier : undefined;
    }

    private async Persist(identifier: string): Promise<void> {
        const annotations = this.lookupAnnotationsByMediaChecksum.get(identifier);
        if(annotations) {
            const first = Object.values(annotations)[0];
            const record: AnnotationRecord = {
                Checksum: { Identifier: first.Checksum.Identifier, Title: first.Checksum.Title },
                Annotations: Object.fromEntries(Object.entries(annotations).map(([ category, annotation ]) => [ category, annotation.Value ])),
            };
            await this.storage.SavePersistent(record, Store.Annotations, identifier);
        } else {
            await this.storage.RemovePersistent(Store.Annotations, identifier);
        }
    }

    private Enqueue(change: () => Promise<void>): Promise<void> {
        const run = this.pending.then(() => this.Load()).then(change);
        this.pending = run.catch(() => { /* keep the chain alive */ });
        return run;
    }

    /** Get all annotations of the media with the given {@link checksum} (Use Case 01) */
    public async GetAll(checksum: MediaChecksum): Promise<Annotation<string, JSONElement>[]> {
        await this.Load();
        const identifier = this.Resolve(checksum);
        return identifier ? Object.values(this.lookupAnnotationsByMediaChecksum.get(identifier)) : [];
    }

    /** Get the value of a single annotation, `undefined` when not set */
    public async Get<C extends string, V extends JSONElement>(checksum: MediaChecksum, category: C): Promise<V | undefined> {
        await this.Load();
        const identifier = this.Resolve(checksum);
        return identifier ? this.lookupAnnotationsByMediaChecksum.get(identifier)?.[category]?.Value as V : undefined;
    }

    /** Get all annotations of a specific category, regardless of the media (Use Case 02) */
    public async GetByCategory<C extends string, V extends JSONElement>(category: C): Promise<Annotation<C, V>[]> {
        await this.Load();
        return Object.values(this.lookupAnnotationsByCategory.get(category) ?? {}) as Annotation<C, V>[];
    }

    /** Set (or replace) the annotation of the given {@link category} for the media with the given {@link checksum} */
    public async Set<C extends string, V extends JSONElement>(value: V, checksum: MediaChecksum, category: C): Promise<void> {
        return this.Enqueue(async () => {
            const previous = this.Resolve(checksum);
            if(previous && previous !== checksum.Identifier) {
                // The media is known by its title, but its identifier changed => move all annotations to the new identifier
                for(const annotation of Object.values(this.lookupAnnotationsByMediaChecksum.get(previous))) {
                    this.Unregister(previous, annotation.Category);
                    this.Register(new Annotation(checksum, annotation.Category, annotation.Value));
                }
                await this.storage.RemovePersistent(Store.Annotations, previous);
            }
            this.Register(new Annotation(checksum, category, value));
            await this.Persist(checksum.Identifier);
            this.AnnotationChangedEventChannel.Value = { Checksum: checksum, Category: category, Value: value };
        });
    }

    /** Remove the annotation of the given {@link category} from the media with the given {@link checksum} */
    public async Remove(checksum: MediaChecksum, category: string): Promise<void> {
        return this.Enqueue(async () => {
            const identifier = this.Resolve(checksum);
            if(!identifier || !this.lookupAnnotationsByMediaChecksum.get(identifier)?.[category]) {
                return;
            }
            this.Unregister(identifier, category);
            await this.Persist(identifier);
            this.AnnotationChangedEventChannel.Value = { Checksum: checksum, Category: category, Value: undefined };
        });
    }
}
