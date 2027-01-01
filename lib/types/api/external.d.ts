import { type WorkbenchService } from './service.js';
/** 对外接口的版本。只有不兼容的改动才加一。 */
export declare const API_VERSION = 1;
/** 一次调用没有成功的原因，供程序判断；给人看的说明在 `message`。 */
export type ApiError = 'usage' | 'login' | 'blocked' | 'changed' | 'needs-accept' | 'failed' | 'token' | 'token-expired' | 'forbidden' | 'scope';
export interface ApiAnswer {
    readonly api: number;
    readonly ok: boolean;
    readonly error?: ApiError;
    readonly message: string;
    readonly [field: string]: unknown;
}
/**
 * 执行一次对外接口的调用。任何失败都写在回答里，不抛出异常。
 * @param secret - 访问令牌；没有时不限制，也不记录。空字符串算作无效的令牌，不能当作没有。
 */
export declare function callExternalApi(service: WorkbenchService, name: string | undefined, input: string, secret?: string): Promise<ApiAnswer>;
