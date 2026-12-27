"use client";
// A small database on the device (IndexedDB), for the apps that keep working with no connection.
export type Run<S extends string> = <T>(store: S, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T> | void) => Promise<T>;

/** `stores` says what each one is keyed by; null means the key is given with every write. */
export function deviceDb<S extends string>(name: string, stores: Record<S, string | null>): Run<S> {
  let opening: Promise<IDBDatabase> | null = null;
  const db = () => {
    opening ??= new Promise<IDBDatabase>((res, rej) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => { for (const [s, keyPath] of Object.entries(stores) as [S, string | null][]) r.result.createObjectStore(s, keyPath ? { keyPath } : undefined); };
      r.onsuccess = () => { r.result.onclose = () => { opening = null; }; res(r.result); };
      r.onerror = () => { opening = null; rej(r.error); };
    });
    return opening;
  };
  return async <T,>(store: S, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T> | void) => {
    const d = await db();
    return new Promise<T>((res, rej) => {
      const tx = d.transaction(store, mode);
      const r = f(tx.objectStore(store));
      // Only when the whole write is safely down.
      tx.oncomplete = () => res(r ? r.result : (undefined as T));
      tx.onerror = tx.onabort = () => rej(tx.error);
    });
  };
}
