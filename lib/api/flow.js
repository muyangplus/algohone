/**
 * 一道题走到了流程的哪一步：验题结果是否仍然有效，发布到过哪些 OJ、之后有没有改动。
 *
 * 两者都读题目目录的 `.aho/`。验题记录由 `check_state.py` 写入，这里只判断它是否过期，规则与脚本一致；
 * 发布记录由面板的发布、更新与核对写入，在命令行中发布的题目，核对一次线上题目后也会记下。
 *
 * @module @muyangplus/algohone/api/flow
 */
import { createHash, webcrypto } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stateFolder } from './legacy.js';
import { listNames } from './progress.js';
const PUBLISHED = 'published.json';
const DIGESTS = 'digests.json';
const FORMAT = 1;
/** JSON 中的纳秒时间超出双精度的精度，差距小于它时视为相同。 */
const MTIME_TOLERANCE_NS = 2_000;
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function readRecord(file) {
    try {
        const value = JSON.parse(readFileSync(file, 'utf8'));
        return isRecord(value) && value.format === FORMAT ? value : undefined;
    }
    catch {
        return undefined;
    }
}
/** 验题记录含有每个测试点的结果，文件不变时不重复解析。 */
const parsed = new Map();
function verifyRecord(dir) {
    const file = join(stateFolder(dir), 'verify.json');
    const modified = statSync(file, { throwIfNoEntry: false })?.mtimeMs;
    if (modified === undefined)
        return undefined;
    const known = parsed.get(file);
    if (known?.modified === modified)
        return known.record;
    const value = readRecord(file);
    const snapshot = value?.snapshot;
    const record = value !== undefined && isRecord(snapshot) && isRecord(snapshot.files) && Array.isArray(snapshot.specKeys) && typeof snapshot.spec === 'string'
        ? {
            ok: value.ok === true,
            pending: value.status === 'pending',
            files: new Map(Object.entries(snapshot.files)),
            specKeys: snapshot.specKeys,
            spec: snapshot.spec,
        }
        : undefined;
    parsed.set(file, { modified, record });
    return record;
}
/** 同时计算摘要的文件数。 */
const MAX_HASHING = 4;
/** 超过这个大小的文件分块读取，不整个放进内存。 */
const STREAM_BYTES = 64 * 1024 * 1024;
let hashing = 0;
const waiting = [];
/** 计算摘要。数据可能有几 GB，所以在线程池中计算，期间服务照常响应。 */
async function hashFile(path, size) {
    if (hashing >= MAX_HASHING)
        await new Promise((resolve) => { waiting.push(resolve); });
    else
        hashing += 1;
    try {
        if (size <= STREAM_BYTES)
            return Buffer.from(await webcrypto.subtle.digest('SHA-256', await readFile(path))).toString('hex');
        const hash = createHash('sha256');
        for await (const chunk of createReadStream(path, { highWaterMark: 1024 * 1024 }))
            hash.update(chunk);
        return hash.digest('hex');
    }
    finally {
        // 有等待的就把名额直接交给它。
        const next = waiting.shift();
        if (next === undefined)
            hashing -= 1;
        else
            next();
    }
}
/** 各题算过的摘要，以题目目录为键。也写入 `.aho/digests.json`，重新打开面板时不必再读一遍数据。 */
const digests = new Map();
function knownDigests(dir) {
    let known = digests.get(dir);
    if (known === undefined) {
        const files = readRecord(join(stateFolder(dir), DIGESTS))?.files;
        known = new Map(Object.entries(isRecord(files) ? files : {}).filter((entry) => {
            const value = entry[1];
            return Array.isArray(value) && typeof value[0] === 'number' && typeof value[1] === 'number' && typeof value[2] === 'string';
        }));
        digests.set(dir, known);
    }
    return known;
}
/** 大小与修改时间都没有变的文件沿用算过的摘要，其余的要读取。 */
function isKnown(known, { name, size, modified }) {
    const saved = known.get(name);
    return saved?.[0] === size && saved[1] === modified;
}
/** 各个文件的摘要，没有算过的读取一次并记下。读不出来的文件不在结果中。 */
async function readDigests(dir, files) {
    const known = knownDigests(dir);
    const unread = files.filter((file) => !isKnown(known, file));
    if (unread.length > 0) {
        await Promise.all(unread.map(async ({ name, size, modified }) => {
            const digest = await hashFile(join(dir, name), size).catch(() => undefined);
            if (digest === undefined)
                known.delete(name);
            else
                known.set(name, [size, modified, digest]);
        }));
        await writeState(dir, DIGESTS, { files: Object.fromEntries(known) });
    }
    return known;
}
/** 修改时间变了、大小没变的文件，内容是否仍与记录相同。只改了修改时间的文件，例如复制来的题库，只需读取一次。 */
async function sameContents(dir, files) {
    const known = knownDigests(dir);
    // 已知有不同的就不必再读其余的。
    if (files.some((file) => isKnown(known, file) && known.get(file.name)[2] !== file.digest))
        return false;
    const read = await readDigests(dir, files);
    return files.every((file) => read.get(file.name)?.[2] === file.digest);
}
/** 与 Python 的 `json.dumps(value, sort_keys=True, ensure_ascii=False)` 相同的文本。 */
function pythonJson(value) {
    if (Array.isArray(value))
        return `[${value.map(pythonJson).join(', ')}]`;
    if (isRecord(value))
        return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}: ${pythonJson(value[key])}`).join(', ')}}`;
    return JSON.stringify(value);
}
function specDigest(dir, keys) {
    let spec;
    try {
        spec = JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8'));
    }
    catch {
        spec = {};
    }
    const chosen = isRecord(spec) ? Object.fromEntries(keys.filter((key) => Object.hasOwn(spec, key)).map((key) => [key, spec[key]])) : {};
    return createHash('sha256').update(pythonJson(chosen)).digest('hex');
}
/**
 * 最近一次验题的结论，之后有改动时为 `stale`。
 * @param dataFiles - `data/` 中的文件名，由调用方读取一次后共用。
 */
export async function verifiedState(dir, dataFiles) {
    const record = verifyRecord(dir);
    if (record === undefined)
        return 'none';
    const added = dataFiles.some((name) => !record.files.has(`data/${name}`) && statSync(join(dir, 'data', name), { throwIfNoEntry: false })?.isFile() === true)
        || listNames(dir).some((name) => /^(?:brute|wrong).*\.(?:cpp|c|java|py|kt)$/.test(name) && !record.files.has(name));
    if (added || specDigest(dir, record.specKeys) !== record.spec)
        return 'stale';
    const touched = [];
    for (const [name, [size, modifiedNs, digest]] of record.files) {
        let info;
        try {
            info = statSync(join(dir, name), { throwIfNoEntry: false });
        }
        catch {
            return 'stale';
        }
        if (info === undefined || info.size !== size)
            return 'stale';
        if (Math.abs(info.mtimeMs * 1e6 - modifiedNs) >= MTIME_TOLERANCE_NS)
            touched.push({ name, size, modified: info.mtimeMs, digest });
    }
    if (touched.length > 0 && !await sameContents(dir, touched))
        return 'stale';
    return record.ok ? 'ok' : record.pending ? 'pending' : 'failed';
}
function publishedRecords(dir) {
    const targets = readRecord(join(stateFolder(dir), PUBLISHED))?.targets;
    if (!isRecord(targets))
        return {};
    return Object.fromEntries(Object.entries(targets).filter((entry) => {
        const value = entry[1];
        return isRecord(value) && typeof value.pid === 'string' && typeof value.base === 'string' && typeof value.at === 'number';
    }));
}
/** 影响 OJ 上题目的文件。 */
function publishedVersions(dir, dataFiles) {
    const inside = (folder, names) => names.map((name) => `${folder}/${name}`);
    return ['problem.md', 'spec.json', ...inside('data', dataFiles), ...['sample', 'additional_file', 'checker'].flatMap((folder) => inside(folder, listNames(join(dir, folder))))].flatMap((name) => {
        const info = statSync(join(dir, name), { throwIfNoEntry: false });
        return info?.isFile() === true ? [{ name, size: info.size, modified: info.mtimeMs }] : [];
    });
}
/** 读取影响 OJ 上题目的文件，随发布记录保存。在开始发布时调用，发布期间的改动才会算作之后的改动。 */
export async function publishedFiles(dir) {
    const versions = publishedVersions(dir, listNames(join(dir, 'data')));
    const read = await readDigests(dir, versions);
    return Object.fromEntries(versions.flatMap(({ name }) => (read.has(name) ? [[name, read.get(name)]] : [])));
}
/**
 * 发布到过哪些 OJ 连接，以及之后本地有没有改动。比较的是内容：解压或复制来的文件，修改时间可能晚于发布时间。
 * @param dataFiles - `data/` 中的文件名，由调用方读取一次后共用。
 */
export async function publicationsOf(dir, dataFiles) {
    const records = Object.entries(publishedRecords(dir));
    if (records.length === 0)
        return [];
    const versions = publishedVersions(dir, dataFiles);
    const changed = async ({ at, files }) => {
        if (at === 0)
            return true;
        // 以前的记录没有文件内容，只能比较修改时间。
        if (!isRecord(files))
            return versions.some(({ modified }) => modified > at);
        if (versions.length !== Object.keys(files).length || versions.some(({ name, size }) => files[name]?.[0] !== size))
            return true;
        return !await sameContents(dir, versions.flatMap((version) => {
            const [, modified, digest] = files[version.name];
            return modified === version.modified ? [] : [{ ...version, digest }];
        }));
    };
    return Promise.all(records.map(async ([key, record]) => {
        const { profileId = key, team, pid, base, at } = record;
        return { profileId, ...(team === undefined ? {} : { team }), pid, base, stale: await changed(record), ...(at === 0 ? {} : { at: new Date(at).toISOString() }) };
    }));
}
/** 只要发布过的位置与编号，不判断有没有改动。 */
export function publishedPlaces(dir) {
    return Object.entries(publishedRecords(dir)).map(([key, { profileId = key, team, pid, base }]) => ({ profileId, ...(team === undefined ? {} : { team }), pid, base }));
}
/** 写入 `.aho/` 中的一份记录。写不进去时忽略：记录只用于提示与加速，不影响已经完成的操作。 */
async function writeState(dir, name, value) {
    try {
        const folder = stateFolder(dir);
        const file = join(folder, name);
        await mkdir(folder, { recursive: true });
        if (!existsSync(join(folder, '.gitignore')))
            await writeFile(join(folder, '.gitignore'), '*\n');
        const temporary = `${file}.${process.pid}.tmp`;
        await writeFile(temporary, JSON.stringify({ format: FORMAT, ...value }));
        await rename(temporary, file);
    }
    catch {
        // 只读目录等情况。
    }
}
/** 记下一次发布。 */
export async function recordPublication(dir, profileId, record) {
    // 连接 id 不含空白，所以不会与团队的键相同。
    const [key, value] = record.team === undefined ? [profileId, record] : [`${profileId} team ${record.team.id}`, { ...record, profileId }];
    await writeState(dir, PUBLISHED, { targets: { ...publishedRecords(dir), [key]: value } });
}
//# sourceMappingURL=flow.js.map