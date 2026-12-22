/** The two functions used here; the package ships no types. */
declare module "js-yaml" {
  export function load(text: string, options?: { schema?: unknown; json?: boolean }): unknown;
  export function dump(value: unknown, options?: { lineWidth?: number; noRefs?: boolean; sortKeys?: boolean; quotingType?: "'" | '"' }): string;
  export const JSON_SCHEMA: unknown;
}
