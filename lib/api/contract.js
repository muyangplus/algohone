/**
 * Shared wire contract between the AlgoHone host API and the Web panel.
 *
 * This module is imported by BOTH halves, so it must stay dependency-free:
 * no Node built-ins, no Cordis, no React. The client bundle inlines the
 * constants and erases the types; the host imports the types only.
 *
 * @module @muyangplus/algohone/api/contract
 */
/** Prefix of every host HTTP route this plugin owns. */
export const API_PREFIX = '/algohone/api';
/** Plugin package name, echoed by `/state`. */
export const PLUGIN_NAME = '@muyangplus/algohone';
/** Online judges a problem package can be built for, in display order. */
export const PACKAGE_LABELS = {
    hydro: 'Hydro',
    hoj: 'HOJ',
    syncoj: '算衡',
    hustoj: 'HUSTOJ',
    qduoj: 'QDUOJ',
    luogu: '洛谷',
    uoj: 'UOJ',
    domjudge: 'DOMjudge',
    dmoj: 'DMOJ',
};
/** Parts of a statement that can be left out, in order. The generator has the same list in `statement_parts.py`. */
export const STATEMENT_PARTS = {
    background: '题目背景', explanation: '样例解释', bigSamples: '大样例', table: '测试点表格', limits: '时间与空间限制', notes: '说明与提示',
};
/** Programs of the skill that are submitted to an OJ to measure its speed. */
export const SHARED_PROGRAMS = ['benchmark.cpp', 'speed_check.cpp'];
/** Display name of each OJ kind. */
export const OJ_LABELS = {
    hydro: 'Hydro',
    hoj: 'HOJ',
    syncoj: '算衡',
    domjudge: 'DOMjudge',
    qduoj: 'QDUOJ',
    uoj: 'UOJ',
};
/** Whether new problems are published with an id chosen here. UOJ assigns its own; on AlgoGauge an id belongs to a contest. */
export function choosesIds(kind) {
    return kind !== 'uoj' && kind !== 'syncoj';
}
/** Whether an OJ is one of {@link BasicOjKind}. */
export function isBasicOj(kind) {
    return kind === 'domjudge' || kind === 'qduoj' || kind === 'uoj';
}
/** The difficulties of HOJ as released. `generator/build_hoj_package.py` has the same list. */
export const DEFAULT_OJ_LEVELS = [{ upTo: 3, level: 0, name: '简单' }, { upTo: 6, level: 1, name: '中等' }, { upTo: 10, level: 2, name: '困难' }];
/** Whether publishing decides the languages of a problem there. DOMjudge and UOJ do not take them with a problem, and AlgoGauge has only C and C++. */
export function mapsLanguages(kind) {
    return kind === 'hydro' || kind === 'hoj' || kind === 'qduoj';
}
/** Whether problems and contests can be put into a team on this OJ. */
export function hasTeams(kind) {
    return kind === 'hoj' || kind === 'hydro';
}
/** What a {@link TeamRef} is called on this OJ. */
export function teamWord(kind) {
    return kind === 'hydro' ? '域' : '团队';
}
/** Whether a problem was published to this connection, and there to this team or outside of any. */
export function isPublishedAt(entry, profile, team) {
    return entry.profileId === profile.id && entry.base === profile.base && entry.team?.id === team?.id;
}
/** Name of a connection, and of the team there if any. */
export function placeName(profile, team) {
    return `${profile.name || profile.id}${team === undefined ? '' : `「${team.name}」`}`;
}
/** Display name of each step. */
export const BATCH_STEPS = { data: '重造数据', validate: '校验数据', verify: '验题', stress: '对拍', check: '检查题目' };
/** Rules each kind of OJ can create a contest with. */
export const CONTEST_RULES = { hydro: ['oi', 'ioi', 'acm'], hoj: ['oi', 'acm'], syncoj: [], domjudge: ['acm'], qduoj: ['oi', 'acm'], uoj: ['oi', 'ioi'] };
/** Display text of each rule. */
export const TIMEOUT_RULES = {
    strict: '按超时算，不符合预期',
    wide: '放宽时限后再判断',
    accept: '错误解法与暴力解法只提醒',
};
/** Colors of code to choose from, with their names in the panel. */
export const CODE_THEMES = { blue: '蓝色关键字', purple: '紫色关键字' };
/** Display names of the texts. */
export const TEMPLATE_LABELS = {
    code: '代码模板', editorial: '题解模板', statement: '题面模板', requirements: '出题要求', misleading: '误导向提示词', contest: '比赛说明',
};
export const CONTEST_LANGUAGES = { cpp: 'C++', c: 'C', java: 'Java', kotlin: 'Kotlin', python: 'Python' };
export const CPP_STANDARDS = ['c++14', 'c++17', 'c++20', 'c++23', 'c++26'];
export const OPTIMIZE_LEVELS = ['O0', 'O1', 'O2', 'O3'];
export const RELAXED_LANGUAGES = { java: 'Java', kotlin: 'Kotlin', python: 'Python' };
export const MAX_TIME_FACTOR = 10;
/** Kinds of contests the guide offers. All but `custom` are built-in presets. */
export const SERIES = {
    noi: { label: 'NOI 系列', use: 'CSP、NOIP、省选、NOI' },
    xcpc: { label: 'ICPC / CCPC', use: '区域赛、省赛、校赛' },
    ioi: { label: 'IOI', use: '按子任务给分' },
    custom: { label: '自定义', use: '自己的 OJ 或其他赛制，默认值自己决定' },
};
/** Colors a group of knowledge points can have, with the hue the panel draws them in; gray has none. */
export const GROUP_COLORS = {
    red: { label: '红', hue: 25 }, coral: { label: '橙红', hue: 40 }, orange: { label: '橙', hue: 58 }, amber: { label: '琥珀', hue: 78 },
    yellow: { label: '黄', hue: 100 }, lime: { label: '黄绿', hue: 125 }, green: { label: '绿', hue: 150 }, teal: { label: '蓝绿', hue: 175 },
    cyan: { label: '青', hue: 200 }, sky: { label: '天蓝', hue: 225 }, blue: { label: '蓝', hue: 255 }, indigo: { label: '靛蓝', hue: 280 },
    violet: { label: '紫', hue: 300 }, magenta: { label: '洋红', hue: 325 }, rose: { label: '玫红', hue: 355 }, gray: { label: '灰', hue: null },
};
/** Services with an OpenAI compatible API. `models` are examples; an empty `base` is filled in by the user. */
export const MODEL_PROVIDERS = {
    deepseek: { label: 'DeepSeek', base: 'https://api.deepseek.com', models: ['deepseek-v4-pro', 'deepseek-flash'] },
    qwen: { label: '通义千问', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', models: ['qwen4-max'] },
    kimi: { label: 'Kimi', base: 'https://api.moonshot.cn/v1', models: ['kimi-k3.1-pro'] },
    glm: { label: '智谱 GLM', base: 'https://open.bigmodel.cn/api/paas/v4', models: ['glm-5.4', 'glm-5.3-flash'] },
    openai: { label: 'OpenAI', base: 'https://api.openai.com/v1', models: ['gpt-6.3-astra'] },
    gemini: { label: 'Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai', models: ['gemini-3.8-flash'] },
    ollama: { label: '本机 Ollama', base: 'http://127.0.0.1:11434/v1', models: [] },
    custom: { label: '其他兼容接口', base: '', models: [] },
};
/** Services on this computer or of unknown kind may work without a key. */
export const needsKey = (provider) => provider !== 'ollama' && provider !== 'custom';
/** Most problems a model gets with one instruction; each of them is copied. */
export const MODEL_PROBLEMS = 50;
/** Kinds of problems the panel can create. */
export const PROBLEM_TYPES = { traditional: '传统题', spj: '特殊评测', interactive: '交互题' };
//# sourceMappingURL=contract.js.map