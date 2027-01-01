import { type Server } from 'node:http';
/**
 * 允许嵌入面板的网页来源，由启动面板的程序用环境变量 `AHO_EMBED_ORIGIN` 给出。
 *
 * 只接受本机的 `http://127.0.0.1:<端口>`：面板能运行代码，不能让别的网站嵌入后诱导点击；写成 `localhost` 时
 * 浏览器认为与面板不是同一站点，不会带上登录 Cookie。不合格时按没有设置处理，仍然禁止嵌入。
 */
export declare function embedOrigin(value: string | undefined): string | undefined;
export interface PanelOptions {
    readonly root: string;
    readonly python: string;
    /** 监听端口；0 表示由系统分配。 */
    readonly port: number;
    /** 沿用的令牌；缺省时新生成一个。 */
    readonly token?: string;
    /** 允许嵌入面板的网页来源，见 {@link embedOrigin}；缺省时禁止嵌入。 */
    readonly embed?: string | undefined;
    /** 用户确认重启时调用，此时回复已经发出。缺省时面板不提供重启。 */
    readonly onRestart?: () => void;
}
export interface RunningPanel {
    readonly port: number;
    readonly token: string;
    /** 带令牌的打开地址。 */
    readonly url: string;
    readonly server: Server;
}
/** 启动面板服务。 */
export declare function startPanel(options: PanelOptions): Promise<RunningPanel>;
/** 用系统默认浏览器打开地址；打不开时用户仍可手工访问。 */
export declare function openBrowser(url: string): void;
