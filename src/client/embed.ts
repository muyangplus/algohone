/**
 * Messages between the standalone panel and the page that embeds it. Their names and fields are part of the external
 * interface in `docs/api.md`.
 *
 * @module @muyangplus/algohone/client/embed
 */

/** Theme variables that the page around the panel can set, by the name used in messages. */
const COLORS: Readonly<Record<string, string>> = {
  page: '--aho-host-page',
  background: '--dsw-alias-bg-base',
  text: '--dsw-alias-label-primary',
  textSecondary: '--dsw-alias-label-secondary',
  textTertiary: '--dsw-alias-label-tertiary',
  border: '--dsw-alias-border-l2',
  borderStrong: '--dsw-alias-border-l3',
  accent: '--dsw-static-blue-500',
  accentFill: '--dsw-static-blue-600',
  danger: '--dsw-alias-label-danger',
  warning: '--dsw-alias-label-warning',
  success: '--dsw-alias-detail-success',
}
const SCHEMES: Readonly<Record<string, string>> = { light: 'light', dark: 'dark', auto: 'light dark' }

export interface PanelTheme {
  /** Value of `color-scheme`. */
  readonly scheme: string
  /** Value of each theme variable; the ones left out go back to the panel's own. */
  readonly variables: ReadonlyMap<string, string | undefined>
}

/**
 * Read a theme message. Each one replaces the theme before it. Unknown names and invalid colors are ignored.
 * @param isColor - whether the browser accepts a text as a color.
 * @returns `undefined` when the data is something else.
 */
export function readTheme(data: unknown, isColor: (value: string) => boolean): PanelTheme | undefined {
  if (typeof data !== 'object' || data === null) return undefined
  const { type, scheme, colors } = data as Record<string, unknown>
  if (type !== 'algohone:theme') return undefined
  const given = typeof colors === 'object' && colors !== null ? colors as Record<string, unknown> : {}
  const colorOf = (name: string): string | undefined => {
    const value = Object.hasOwn(given, name) ? given[name] : undefined
    return typeof value === 'string' && value.length <= 200 && !/var\(/i.test(value) && isColor(value) ? value : undefined
  }
  return {
    scheme: typeof scheme === 'string' && Object.hasOwn(SCHEMES, scheme) ? SCHEMES[scheme]! : SCHEMES.auto!,
    variables: new Map([
      // Cards get the exact color, not one made lighter for dark themes.
      ['--aho-host-lift', colorOf('background') === undefined ? undefined : 'transparent'] as const,
      ...Object.entries(COLORS).map(([name, variable]) => [variable,
        colorOf(name) ?? (name === 'accentFill' ? colorOf('accent') : undefined)] as const),
    ]),
  }
}

/** Origin of the page around the panel, when the program that started the panel allowed it; `undefined` elsewhere. */
export const EMBEDDER: string | undefined = typeof window === 'undefined' || window.parent === window
  ? undefined
  : document.querySelector<HTMLMetaElement>('meta[name="aho-embed"]')?.content || undefined

function tell(message: Readonly<Record<string, unknown>> & { readonly type: string }): void {
  if (EMBEDDER !== undefined) window.parent.postMessage({ api: 1, ...message }, EMBEDDER)
}

/** Tell the page around the panel what is open. `link` can follow the `#` of an address. */
export function tellLocation(link: string, title: string): void {
  tell({ type: 'algohone:location', link, title })
}

/** Follow the theme of the page around the panel, and ask for it. */
export function followTheme(): void {
  if (EMBEDDER === undefined) return
  window.addEventListener('message', (event) => {
    if (event.origin !== EMBEDDER || event.source !== window.parent) return
    const theme = readTheme(event.data, (value) => CSS.supports('color', value))
    if (theme === undefined) return
    const { style } = document.documentElement
    style.colorScheme = theme.scheme
    for (const [name, value] of theme.variables) {
      if (value === undefined) style.removeProperty(name)
      else style.setProperty(name, value)
    }
  })
  tell({ type: 'algohone:ready' })
}
