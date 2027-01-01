/**
 * 面板的每个动作怎样对外开放：要什么权限、可以写哪些字段、是否先预演再确认，或者为什么不开放。
 *
 * 类型要求每个动作都写在这里，所以新增动作时必须先决定是否开放。开放的动作在 `algohone api` 中与动作同名，
 * 名称与字段属于对外接口，承诺见 `docs/api.md`：可以增加，不能改名、删除或改变含义。
 *
 * @module @muyangplus/algohone/api/actions
 */
import type { Scope } from './access.js';
import type { WorkbenchAction } from './contract.js';
export type ActionKind = WorkbenchAction['kind'];
export interface OpenAction {
    readonly scopes: readonly Scope[];
    /** 可以写的字段，以空格分隔；以 `?` 结尾的可以省略。 */
    readonly fields: string;
    /** 先预演，带上确认码再执行。 */
    readonly confirm?: true;
    /** 要用到 OJ 连接：请求写 `connection`，可以写 `login`，值交给动作的这个字段。 */
    readonly connection?: 'id' | 'profileId';
}
/** 不开放的原因。 */
type Closed = string;
export declare const ACTIONS: Readonly<Record<ActionKind, OpenAction | Closed>>;
/** 开放的动作。 */
export declare function openAction(kind: string): OpenAction | undefined;
/** 这个请求是否先预演再确认。批量检查只在重造数据时会覆盖内容。 */
export declare function needsConfirm(kind: string, request: Readonly<Record<string, unknown>>): boolean;
/** 这次请求要的全部权限，有些字段另外要求权限。 */
export declare function scopesOf(kind: string, request: Readonly<Record<string, unknown>>): readonly Scope[];
export {};
