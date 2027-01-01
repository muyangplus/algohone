import type { ModelUsage } from './contract.js';
/** 服务拒绝了请求，或者连不上。说明里不含密钥。 */
export declare class ModelError extends Error {
    readonly status: number;
    constructor(message: string, status?: number);
}
export interface ToolCall {
    readonly id: string;
    readonly type: 'function';
    readonly function: {
        readonly name: string;
        readonly arguments: string;
    };
}
export interface Message {
    readonly role: 'system' | 'user' | 'assistant' | 'tool';
    readonly content: string | null;
    readonly tool_calls?: readonly ToolCall[];
    readonly tool_call_id?: string;
}
/** 提供给模型的一个工具；`parameters` 是 JSON Schema。 */
export interface ToolSpec {
    readonly name: string;
    readonly description: string;
    readonly parameters: object;
}
export interface Endpoint {
    readonly base: string;
    readonly model: string;
    readonly key: string | undefined;
    readonly proxyFor: (url: URL) => string | undefined;
}
export interface Answer {
    readonly message: Message;
    readonly usage: ModelUsage;
    /** 到达输出上限，回答不完整。 */
    readonly cut: boolean;
}
/** 整理接口地址。整个对话地址粘贴进来时去掉末尾；经过公网时只接受 https，否则密钥会明文传输。 */
export declare function normalizeBase(input: string): string;
/** 等一会儿；中止时立刻返回。 */
export declare function pause(ms: number, signal: AbortSignal): Promise<void>;
/** 请模型回答一次。 */
export declare function chat(endpoint: Endpoint, messages: readonly Message[], tools: readonly ToolSpec[], signal: AbortSignal, onRetry?: (reason: string) => void): Promise<Answer>;
/** 服务提供的模型名。 */
export declare function listModels(endpoint: Omit<Endpoint, 'model'>, signal: AbortSignal): Promise<string[]>;
