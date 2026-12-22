/**
 * The single icon set of the web app. Every arrow, chevron, check or symbol used to be a text glyph
 * (→ ↗ ⌄ ✓ ×…), which renders differently per font and OS, sits off the baseline and cannot be
 * stroke-matched. These are 24×24 outline icons with one stroke width, drawn in currentColor and sized
 * at 1em, so they follow the surrounding text size and colour.
 *
 * The markup is static and authored here (never user input), so it is safe to inject both in React and
 * in the custom cursor, which builds its DOM outside React.
 */
const PATHS = {
  "arrow-right": '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  "arrow-left": '<path d="M19 12H5"/><path d="m11 6-6 6 6 6"/>',
  "arrow-up": '<path d="M12 19V5"/><path d="m6 11 6-6 6 6"/>',
  "arrow-down": '<path d="M12 5v14"/><path d="m6 13 6 6 6-6"/>',
  "arrow-up-right": '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>',
  "arrow-down-left": '<path d="M17 7 7 17"/><path d="M16 17H7V8"/>',
  "chevron-right": '<path d="m9 6 6 6-6 6"/>',
  "chevron-left": '<path d="m15 6-6 6 6 6"/>',
  "chevron-down": '<path d="m6 9 6 6 6-6"/>',
  "chevron-up": '<path d="m6 15 6-6 6 6"/>',
  star: '<path d="m12 3.8 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  close: '<path d="M6 6l12 12"/><path d="M18 6 6 18"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 7.6h.01"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5"/><path d="M12 16.4h.01"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.34 5.66"/><path d="M20 5v6h-6"/>',
  storage: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.66 3.13 3 7 3s7-1.34 7-3V6"/><path d="M5 12v6c0 1.66 3.13 3 7 3s7-1.34 7-3v-6"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.6 2.6 3.8 5.600 3.800 9s-1.200 6.400-3.800 9c-2.600-2.600-3.800-5.600-3.800-9s1.200-6.400 3.800-9Z"/>',
  wallet: '<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18"/><path d="M16.5 14.5h.01"/>',
  inbox: '<path d="M3 13h5l1.5 3h5l1.5-3h5"/><path d="M5.5 5h13L21 13v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5Z"/>',
  folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2.2h7.4a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><path d="M12 14.4v2.4"/>',
  "file-zip": '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M10 4.5h1.5"/><path d="M8.5 6.5H10"/><path d="M10 8.5h1.5"/><path d="M8.5 10.5H10"/><rect x="8.5" y="12.5" width="3" height="4" rx="1"/>',
  "shield-check": '<path d="M12 3.2 19 6v5.2c0 4.4-2.9 7.9-7 9.6-4.1-1.7-7-5.2-7-9.6V6Z"/><path d="m9 12 2.2 2.2 3.8-4.2"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
  "eye-off": '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/><path d="m4 4 16 16"/>',
  diamond: '<path d="M12 3.5 20 12l-8 8.5L4 12Z"/>',
  "diamond-filled": '<path d="M12 3.5 20 12l-8 8.5L4 12Z" fill="currentColor"/>',
  trash: '<path d="M4.5 7h15"/><path d="M9.5 7V4.5h5V7"/><path d="m6.5 7 1 13h9l1-13"/><path d="M10 11v5.5"/><path d="M14 11v5.5"/>',
  "check-square": '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  archive: '<rect x="3.5" y="4" width="17" height="5" rx="1.5"/><path d="M5 9v9.5a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5V9"/><path d="M10 13h4"/>',
  user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5.5 19a6.5 6.5 0 0 1 13 0"/>',
  mail: '<rect x="3.5" y="6" width="17" height="12.5" rx="2"/><path d="m4.5 7.5 7.5 6 7.5-6"/>',
  "folder-plus": '<path d="M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2.2h7.4a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z"/><path d="M12 11v5"/><path d="M9.5 13.5h5"/>',
  "file-plus": '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M12 11.5v6"/><path d="M9 14.5h6"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/>',
  "file-text": '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M8.5 12.5h7"/><path d="M8.5 16h4.5"/>',
  "file-table": '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M8.5 11.5h7v6h-7Z"/><path d="M8.5 14.5h7"/><path d="M12 11.5v6"/>',
  "file-code": '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="m10 12-2 2.5 2 2.5"/><path d="m14 12 2 2.5-2 2.5"/>',
  "file-image": '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="m7.5 18 3-3.5 2 2 1.5-1.5 2.5 3"/><path d="M9.5 11.5h.01"/>',
  "file-video": '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="m10.2 11.8 4.3 2.7-4.3 2.7Z"/>',
  "file-audio": '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M11 16.5v-5l3.5-.8v5"/><circle cx="9.7" cy="16.5" r="1.3"/><circle cx="13.2" cy="15.7" r="1.3"/>',
  "lock-open": '<rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 7.7-1.5"/><path d="M12 14.4v2.4"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  pencil: '<path d="M4 20h4L18.5 9.5a2.12 2.12 0 0 0-3-3L5 17v3"/><path d="m13.5 8.5 2 2"/>',
  download: '<path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M5 19.5h14"/>',
  grip: '<circle cx="9" cy="6.5" r="1.1" fill="currentColor"/><circle cx="15" cy="6.5" r="1.1" fill="currentColor"/><circle cx="9" cy="12" r="1.1" fill="currentColor"/><circle cx="15" cy="12" r="1.1" fill="currentColor"/><circle cx="9" cy="17.5" r="1.1" fill="currentColor"/><circle cx="15" cy="17.5" r="1.1" fill="currentColor"/>',
  quote: '<path d="M10 8H6.5A1.5 1.5 0 0 0 5 9.5V13a1.5 1.5 0 0 0 1.5 1.5H9V17a2 2 0 0 1-2 2"/><path d="M19 8h-3.5A1.5 1.5 0 0 0 14 9.5V13a1.5 1.5 0 0 0 1.5 1.5H18V17a2 2 0 0 1-2 2"/>',
  infinity: '<path d="M12 12c-2-2.7-3.6-4-5.5-4a4 4 0 0 0 0 8c1.9 0 3.5-1.3 5.5-4Zm0 0c2 2.7 3.6 4 5.5 4a4 4 0 0 0 0-8c-1.9 0-3.5 1.3-5.5 4Z"/>',
  "layout-grid": '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  "layout-list": '<path d="M9 6h11"/><path d="M9 12h11"/><path d="M9 18h11"/><path d="M4.5 6h.01"/><path d="M4.5 12h.01"/><path d="M4.5 18h.01"/>',
  message: '<path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 17h-7l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 5Z"/>',
  qr: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2h-2z"/><path d="M18 18h2v2h-2z"/><path d="M14 18h1"/><path d="M18 14h2"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 17.5h2"/>',
  monitor: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M9 20h6"/><path d="M12 16.5V20"/>',
  warning: '<path d="M12 4 21 19.5H3Z"/><path d="M12 10v4.5"/><path d="M12 17.3h.01"/>',
  home: '<path d="M4 11.2 12 4.5l8 6.7"/><path d="M6.2 9.6V19h11.6V9.6"/><path d="M10 19v-5h4v5"/>',
  dot: '<circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none"/>',
} as const;

export type IconName = keyof typeof PATHS;

/** Text glyphs that older code (and cursor attributes) still use, mapped to the icon that replaces them. */
export const GLYPH_ICONS: Readonly<Record<string, IconName>> = {
  "→": "arrow-right",
  "←": "arrow-left",
  "↑": "arrow-up",
  "↓": "arrow-down",
  "↗": "arrow-up-right",
  "↙": "arrow-down-left",
  "›": "chevron-right",
  "‹": "chevron-left",
  "⌄": "chevron-down",
  "⌃": "chevron-up",
  "✓": "check",
  "×": "close",
  "✕": "close",
  "+": "plus",
  "−": "minus",
  "–": "minus",
  "☑": "check-square",
  "△": "warning",
  "⌑": "folder",
  "∞": "infinity",
  "-": "minus",
  "!": "alert",
  i: "info",
  "⌕": "search",
  "↻": "refresh",
  "⌂": "storage",
  "◌": "wallet",
  "◇": "diamond",
  "◆": "diamond-filled",
  trash: "trash",
};

function svgAttributes(): string {
  return 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"';
}

/** SVG markup for DOM code outside React (the custom cursor). Returns null for an unknown glyph. */
export function iconMarkup(nameOrGlyph: string): string | null {
  const name = (nameOrGlyph in PATHS ? nameOrGlyph : GLYPH_ICONS[nameOrGlyph]) as IconName | undefined;
  return name ? `<svg aria-hidden="true" class="icon" ${svgAttributes()}>${PATHS[name]}</svg>` : null;
}

const FAMILIES: readonly (readonly [IconName, RegExp])[] = [
  ["file-image", /^(?:jpe?g|png|gif|webp|avif|heic|heif|svg|bmp|tiff?|ico|psd|ai|raw|cr2|nef|dng)$/u],
  ["file-video", /^(?:mp4|mov|mkv|avi|webm|m4v|wmv|mpe?g)$/u],
  ["file-audio", /^(?:mp3|wav|flac|aac|ogg|m4a|opus|aiff?|wma)$/u],
  ["file-zip", /^(?:zip|rar|7z|tar|gz|tgz|bz2|xz|zst)$/u],
  ["file-table", /^(?:csv|tsv|xlsx?|ods|numbers|parquet)$/u],
  ["file-code", /^(?:json|xml|ya?ml|toml|html?|css|m?[jt]sx?|py|sh|ps1|sql|php|java|cs?|cpp|h|go|rs|rb)$/u],
  ["file-text", /^(?:txt|md|pdf|docx?|odt|rtf|pages|log|epub|pptx?|odp|key)$/u],
];

/** The icon of a file from its name: a drawing per family, since the extension is already written beside it. */
export function fileIconName(name: string): IconName {
  const extension = /\.([a-z0-9]+)$/iu.exec(name)?.[1]?.toLowerCase() ?? "";
  return FAMILIES.find(([, pattern]) => pattern.test(extension))?.[0] ?? "file";
}

export function Icon(props: { name: IconName; className?: string; label?: string }) {
  return (
    <svg
      aria-hidden={props.label ? undefined : true}
      aria-label={props.label}
      className={props.className ? `icon ${props.className}` : "icon"}
      dangerouslySetInnerHTML={{ __html: PATHS[props.name] }}
      fill="none"
      role={props.label ? "img" : undefined}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.75}
      viewBox="0 0 24 24"
    />
  );
}

/** Renders the icon for a legacy glyph, or the glyph itself when no icon matches (e.g. a digit). */
export function GlyphIcon(props: { glyph: string; className?: string }) {
  const name = GLYPH_ICONS[props.glyph];
  return name ? <Icon name={name} {...(props.className ? { className: props.className } : {})} /> : <>{props.glyph}</>;
}
