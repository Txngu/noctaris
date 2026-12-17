export declare const RB_API: string;
export declare function rbCard(c: any): Record<string, unknown>;
export declare function importRiftbound(o: { db: any; getJson: (url: string) => Promise<any>; onProgress?: (done: number, total: number, set: string) => void }): Promise<{ sets: number; cards: number; failed: string[] }>;
