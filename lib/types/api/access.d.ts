/** 权限的名称与说明。已有的名称不能改，新的权限不会自动加给旧令牌。 */
export declare const SCOPES: {
    readonly read_problems: "读取题目列表、检查结果、知识点、比赛计划、连接、设置与版本记录，不含题面与代码全文";
    readonly read_content: "读取题面、题解、代码与改动的全文";
    readonly edit_problems: "新建、导入题目，修改难度、标签与题面设置，保存审查结果；与 run_checks 一起可以重造数据";
    readonly run_checks: "检查、评测、验题、对拍与测速，会运行题目中的程序";
    readonly build: "生成题目包、比赛材料与盲审题面";
    readonly manage_contests: "新建、修改与删除比赛计划";
    readonly publish: "核对、发布与更新 OJ 上的题目";
    readonly create_contest: "在 OJ 上创建比赛";
    readonly read_scores: "取得比赛成绩并分析";
    readonly manage_settings: "修改模板预设、知识点、赛事系列与评测设置";
    readonly manage_git: "保存、恢复与推送题目版本，更换保存位置";
    readonly propose: "提交修改建议，由使用者在面板中决定是否采用";
};
export type Scope = keyof typeof SCOPES;
/** 只读的权限；签发时含其他权限的，默认有效期较短。 */
export declare const isReadScope: (scope: Scope) => boolean;
export interface ApiToken {
    readonly id: string;
    readonly name: string;
    readonly scopes: readonly Scope[];
    /** 只能用于这个工作台根目录。 */
    readonly root: string;
    readonly createdAt: string;
    /** 没有时不过期。 */
    readonly expiresAt?: string;
    readonly revokedAt?: string;
}
export interface CallRecord {
    readonly at: string;
    /** 令牌无效时为 null。 */
    readonly token: string | null;
    readonly name: string | null;
    readonly operation: string;
    readonly target: string;
    /** `ok`、`preview` 或错误代码。 */
    readonly result: string;
}
export declare const DAY_MS: number;
export declare const isForRoot: (token: ApiToken, root: string) => boolean;
export declare const isExpired: ({ expiresAt }: ApiToken) => boolean;
export declare class ApiTokens {
    private readonly homeDir;
    private readonly file;
    private readonly log;
    constructor(homeDir: string);
    private read;
    private write;
    list(): ApiToken[];
    /** 签发一枚令牌；明文只在这里返回一次。 */
    issue({ name, scopes, root, days }: {
        readonly name: string;
        readonly scopes: readonly Scope[];
        readonly root: string; /** 没有时不过期。 */
        readonly days?: number | undefined;
    }): {
        readonly secret: string;
        readonly token: ApiToken;
    };
    /** 立即作废，保留记录。@returns 没有这枚令牌时为 undefined。 */
    revoke(id: string): ApiToken | undefined;
    /** 明文对应的令牌，包括已过期的；没有或已撤销时为 undefined。 */
    find(secret: string): ApiToken | undefined;
    record(call: Omit<CallRecord, 'at'>): void;
    /** 最近的调用，新的在后。 */
    calls(limit: number): CallRecord[];
}
