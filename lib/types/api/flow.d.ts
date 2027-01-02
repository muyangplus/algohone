import type { ProblemPublication, TeamRef, VerifiedState } from './contract.js';
/** 一个文件的大小、修改时间与内容摘要。 */
type FileDigest = readonly [size: number, modified: number, digest: string];
/** 影响 OJ 上题目的文件，以相对于题目目录的路径为键。 */
export type PublishedFiles = Readonly<Record<string, FileDigest>>;
/** 一次发布的记录；`at` 是开始发布的时间，为 0 时表示核对过、线上与本地不同。 */
interface PublishedRecord {
    readonly pid: string;
    readonly base: string;
    readonly at: number;
    /** 发布到团队时写明连接与团队：同一连接的全站与各个团队分开记录。 */
    readonly profileId?: string;
    readonly team?: TeamRef;
    /** 发布时各个文件的内容，用来判断之后有没有改动。0.11.2 及以前的记录没有这一项。 */
    readonly files?: PublishedFiles;
}
/**
 * 最近一次验题的结论，之后有改动时为 `stale`。
 * @param dataFiles - `data/` 中的文件名，由调用方读取一次后共用。
 */
export declare function verifiedState(dir: string, dataFiles: readonly string[]): Promise<VerifiedState>;
/** 读取影响 OJ 上题目的文件，随发布记录保存。在开始发布时调用，发布期间的改动才会算作之后的改动。 */
export declare function publishedFiles(dir: string): Promise<PublishedFiles>;
/**
 * 发布到过哪些 OJ 连接，以及之后本地有没有改动。比较的是内容：解压或复制来的文件，修改时间可能晚于发布时间。
 * @param dataFiles - `data/` 中的文件名，由调用方读取一次后共用。
 */
export declare function publicationsOf(dir: string, dataFiles: readonly string[]): Promise<ProblemPublication[]>;
/** 只要发布过的位置与编号，不判断有没有改动。 */
export declare function publishedPlaces(dir: string): Pick<ProblemPublication, 'profileId' | 'team' | 'pid' | 'base'>[];
/** 记下一次发布。 */
export declare function recordPublication(dir: string, profileId: string, record: Omit<PublishedRecord, 'profileId'>): Promise<void>;
export {};
