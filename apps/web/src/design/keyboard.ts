/**
 * Which key was pressed, whatever the keyboard layout (AZERTY, QWERTY, QWERTZ, Dvorak, Cyrillic…).
 * Alt and AltGr change the character reported by the browser, and the digit row needs Shift on AZERTY: the printed
 * letter comes from the character when it is a plain letter, else from the real layout, else from the key's position.
 */
interface KeyboardApi extends EventTarget { getLayoutMap(): Promise<ReadonlyMap<string, string>> }
let layout: ReadonlyMap<string, string> | null = null;
const keyboard = typeof navigator === "undefined" ? undefined : (navigator as Navigator & { keyboard?: KeyboardApi }).keyboard;
const readLayout = () => { keyboard?.getLayoutMap?.().then((map) => { layout = map; }, () => undefined); };
if (typeof window !== "undefined") {
  readLayout();
  // The layout can be switched at any time (Win + Space); browsers do not announce it reliably.
  window.addEventListener("focus", readLayout);
}
const LETTER = /^[a-z]$/iu;

type Key = Pick<KeyboardEvent, "key" | "code">;

/** Lower-case Latin letter printed on the key, or "". */
export function keyLetter(event: Key, map: ReadonlyMap<string, string> | null = layout): string {
  if (LETTER.test(event.key)) return event.key.toLowerCase();
  const printed = map?.get(event.code) ?? "";
  if (LETTER.test(printed)) return printed.toLowerCase();
  // A Latin layout says this key is not a letter; other alphabets print the Latin letter at the usual place.
  if (map && /^[\x20-\x7e]$/u.test(printed)) return "";
  return /^Key[A-Z]$/u.test(event.code) ? event.code.slice(3).toLowerCase() : "";
}

/** "1" to "9" from the digit row (with or without Shift) or the numeric pad, or "". */
export function keyDigit(event: Key): string {
  const position = /^(?:Digit|Numpad)([1-9])$/u.exec(event.code);
  return position ? position[1]! : /^[1-9]$/u.test(event.key) ? event.key : "";
}
