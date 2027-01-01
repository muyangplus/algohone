/**
 * Messages between the standalone panel and the page that embeds it. Their names and fields are part of the external
 * interface in `docs/api.md`.
 *
 * @module @muyangplus/algohone/client/embed
 */
export interface PanelTheme {
    /** Value of `color-scheme`. */
    readonly scheme: string;
    /** Value of each theme variable; the ones left out go back to the panel's own. */
    readonly variables: ReadonlyMap<string, string | undefined>;
}
/**
 * Read a theme message. Each one replaces the theme before it. Unknown names and invalid colors are ignored.
 * @param isColor - whether the browser accepts a text as a color.
 * @returns `undefined` when the data is something else.
 */
export declare function readTheme(data: unknown, isColor: (value: string) => boolean): PanelTheme | undefined;
/** Origin of the page around the panel, when the program that started the panel allowed it; `undefined` elsewhere. */
export declare const EMBEDDER: string | undefined;
/** Tell the page around the panel what is open. `link` can follow the `#` of an address. */
export declare function tellLocation(link: string, title: string): void;
/** Follow the theme of the page around the panel, and ask for it. */
export declare function followTheme(): void;
