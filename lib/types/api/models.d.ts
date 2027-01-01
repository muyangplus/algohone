import { type InboxState, type ModelDraft, type ModelEntry } from './contract.js';
import type { Inbox } from './inbox.js';
import { type Workspace } from './model-tools.js';
import type { PasswordVault } from './passwords.js';
import { type Running } from './running.js';
/** 使用者的输入有误，说明可以直接显示。 */
export declare class ModelInputError extends Error {
}
/** 工作台提供的操作。 */
export interface ModelHost {
    readonly homeDir: string;
    readonly rootDir: string;
    readonly vault: PasswordVault;
    readonly inbox: Inbox;
    readonly running: Running;
    readonly proxyFor: (url: URL) => string | undefined;
    /** 题目名对应的真实目录；不存在或不在工作台内时抛出错误。 */
    readonly locate: (name: string) => Promise<string>;
    /** 以副本目录为根目录的工作台。 */
    readonly workspace: (root: string, agent: string, stop: AbortSignal) => Omit<Workspace, 'root' | 'problems' | 'originals'>;
    /** 副本检查与验题的结果。 */
    readonly inspect: (root: string, problem: string, stop: AbortSignal) => Promise<{
        readonly ok: boolean;
        readonly message: string;
    }>;
    /** 可以直接说给模型的错误。 */
    readonly expected: (error: unknown) => boolean;
}
export declare class ModelStore {
    private readonly host;
    private readonly file;
    private readonly usageFile;
    private readonly drafts;
    /** 没有勾选记住的密钥，与从系统取出过的密钥，以 {@link keyName} 为键。 */
    private readonly keys;
    /** 这个进程正在处理的指令。 */
    private readonly active;
    private readonly queue;
    private slots;
    constructor(host: ModelHost);
    private saved;
    private write;
    list(): ModelEntry[];
    private require;
    /** 保存一个接口。@returns 它的编号，以及密钥没有按要求记住时的说明。 */
    save(input: unknown, key: unknown, remember: unknown): Promise<{
        readonly id: string;
        readonly note: string;
    }>;
    private base;
    private cleanKey;
    private forget;
    delete(id: unknown): Promise<void>;
    private keyOf;
    private endpoint;
    /** 发送一次简短的请求，看密钥、模型名与工具调用是否可用。结果会保存，显示在列表中。 */
    test(id: unknown): Promise<{
        readonly ok: boolean;
        readonly message: string;
    }>;
    names(id: unknown, base: unknown, key: unknown): Promise<string[]>;
    private usage;
    private count;
    private folder;
    private read;
    private update;
    /** 给指令附上模型的进度。运行它的进程已经退出时，记为没有完成。 */
    decorate(state: InboxState): InboxState;
    /** 开始处理一条指令，不等它完成。@returns 指令的编号。 */
    start(input: {
        readonly model: unknown;
        readonly problems: unknown;
        readonly label: string;
        readonly text: string;
        readonly about?: string;
    }): Promise<string>;
    /** 停止。已经改好的部分留着，可以核对。 */
    stop(id: unknown): void;
    private work;
    /** 与模型对话，直到它不再调用工具。 */
    private converse;
    /** 结束后统计改动，并检查有改动的副本。 */
    private settle;
    /** 已经结束、属于这个工作台的一次运行。 */
    private finished;
    draft(id: unknown): Promise<ModelDraft>;
    /** 写入选中的文件。@returns 没有写入的文件与原因，以及还剩多少没有处理。 */
    apply(id: unknown, files: unknown): Promise<{
        readonly done: number;
        readonly failed: readonly string[];
        readonly left: number;
    }>;
    dismiss(id: unknown): void;
    /** 从列表中移除一条指令之前，确认它没有在运行，也没有等待核对的改动。 */
    release(id: string): void;
    /** 指令的记录已经不在时，删除它的副本。 */
    private prune;
    /** 等正在停止的运行收尾，供关闭进程与测试使用。 */
    idle(): Promise<void>;
}
