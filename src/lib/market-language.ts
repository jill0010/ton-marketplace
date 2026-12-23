import type { Language } from "./language-context"

// Display order is independent of the selected locale and browser priorities.
export const marketLanguages: Record<Language, string> = {
  en: "English", ru: "Русский", zh: "简体中文", "zh-TW": "繁體中文",
  ar: "العربية", es: "Español", fr: "Français", ja: "日本語",
}

function supported(value: string | null): value is Language {
  return value !== null && Object.hasOwn(marketLanguages, value)
}

export function resolveMarketLanguage(saved: string | null, preferences: readonly string[]): Language {
  if (supported(saved)) return saved
  for (const tag of preferences) {
    try {
      const { language, script, region } = new Intl.Locale(tag)
      if (language === "zh") {
        if (script === "Hant") return "zh-TW"
        if (script === "Hans") return "zh"
        return region === "TW" || region === "HK" || region === "MO" ? "zh-TW" : "zh"
      }
      if (supported(language)) return language
    } catch {
      // A malformed preference must not mask the next valid language.
    }
  }
  return "en"
}
