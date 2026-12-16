/** Browser preferences are applied after hydration, never during the first shared server/client render. */
export function preferredInterfaceLanguage(saved: string | null | undefined, browser: string | null | undefined): string {
  const supported = new Set(["en", "es", "fr", "de", "pt", "ja", "zh"]);
  for (const value of [saved, browser]) {
    const code = value?.trim().toLowerCase().split(/[-_]/)[0];
    if (code && supported.has(code)) return code;
  }
  return "en";
}
