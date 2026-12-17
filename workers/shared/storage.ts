export interface StorageAdapter {
  get(key: string): Promise<ArrayBuffer | null>;
  put(key: string, bytes: ArrayBuffer): Promise<void>;
  delete(key: string): Promise<void>;
}

export class KvStorageAdapter implements StorageAdapter {
  constructor(private readonly namespace: KVNamespace) {}

  get(key: string) {
    return this.namespace.get(key, "arrayBuffer");
  }

  put(key: string, bytes: ArrayBuffer) {
    return this.namespace.put(key, bytes);
  }

  delete(key: string) {
    return this.namespace.delete(key);
  }
}
