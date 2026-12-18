import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * Merge Tailwind CSS classes with clsx
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Extract the local name from an IRI
 * e.g., "http://example.org/ontology#Person" -> "Person"
 */
export function getLocalName(iri: string): string {
  const hashIndex = iri.lastIndexOf("#");
  if (hashIndex !== -1) {
    return iri.substring(hashIndex + 1);
  }
  const slashIndex = iri.lastIndexOf("/");
  if (slashIndex !== -1) {
    return iri.substring(slashIndex + 1);
  }
  return iri;
}

/**
 * Get the namespace from an IRI
 * e.g., "http://example.org/ontology#Person" -> "http://example.org/ontology#"
 */
export function getNamespace(iri: string): string {
  const hashIndex = iri.lastIndexOf("#");
  if (hashIndex !== -1) {
    return iri.substring(0, hashIndex + 1);
  }
  const slashIndex = iri.lastIndexOf("/");
  if (slashIndex !== -1) {
    return iri.substring(0, slashIndex + 1);
  }
  return "";
}

/**
 * Format a date string for display
 */
export function formatDate(dateString: string): string {
  return new Date(dateString).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/**
 * Format a date string with time
 */
export function formatDateTime(dateString: string): string {
  return new Date(dateString).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Format a timestamp as a compact relative age, falling back to a locale date. */
export function formatTimeAgo(dateInput: Date | string, now = new Date()): string {
  const date = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (Number.isNaN(date.getTime())) return "";
  const diffMs = now.getTime() - date.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  const diffHrs = Math.floor(diffMs / 3_600_000);
  const diffDays = Math.floor(diffMs / 86_400_000);

  // A minute of clock skew still reads as "just now"; a later time gets its date.
  if (diffMs < -60_000) return date.toLocaleDateString();
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHrs < 24) return `${diffHrs}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}

/**
 * Get the preferred label from a list of localized strings
 */
export function getPreferredLabel(
  labels: { value: string; lang: string }[],
  preferredLang = "en"
): string {
  if (!labels.length) return "";

  // Try to find the preferred language
  const preferred = labels.find((l) => l.lang === preferredLang);
  if (preferred) return preferred.value;

  // Then the same language under another region or case: "en-US" or "EN" for
  // "en", and "en" for "en-GB".
  const primary = preferredLang.toLowerCase().split("-")[0];
  const sameLanguage = labels.find((l) => (l.lang ?? "").toLowerCase().split("-")[0] === primary);
  if (sameLanguage) return sameLanguage.value;

  // Fall back to first label
  return labels[0].value;
}

/**
 * Generate a UUID v4
 */
export function generateId(): string {
  return crypto.randomUUID();
}

/**
 * Debounce a function
 */
export function debounce<T extends (...args: unknown[]) => unknown>(
  fn: T,
  delay: number
): (...args: Parameters<T>) => void {
  let timeoutId: ReturnType<typeof setTimeout>;

  return (...args: Parameters<T>) => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn(...args), delay);
  };
}

/** Map bare language codes to their default country code for flag rendering */
const LANG_TO_COUNTRY: Record<string, string> = {
  en: "US",
  la: "VA",
  ja: "JP",
  ko: "KR",
  zh: "CN",
  hi: "IN",
  ur: "PK",
  bn: "BD",
  ta: "IN",
  te: "IN",
  mr: "IN",
  gu: "IN",
  kn: "IN",
  ml: "IN",
  pa: "IN",
  vi: "VN",
  uk: "UA",
  el: "GR",
  he: "IL",
  ar: "SA",
  fa: "IR",
  cs: "CZ",
  da: "DK",
  sv: "SE",
  nb: "NO",
  nn: "NO",
  et: "EE",
  sl: "SI",
  sq: "AL",
  ms: "MY",
  ga: "IE",
  cy: "GB",
  eu: "ES",
  ca: "ES",
  gl: "ES",
  sw: "KE",
  af: "ZA",
  zu: "ZA",
};

/**
 * Convert an ISO language tag to a flag emoji.
 * - `xx-YY` → uses YY country code
 * - `xx` bare code → lookup table or self-mapping heuristic (e.g. `de`→`DE`)
 * Returns null if the code can't be mapped.
 */
export function langToFlag(lang: string): string | null {
  if (!lang) return null;
  const normalized = lang.trim().toLowerCase();
  if (!normalized) return null;

  let countryCode: string | undefined;

  if (normalized.includes("-")) {
    const parts = normalized.split("-");
    countryCode = parts[parts.length - 1].toUpperCase();
  } else {
    countryCode = LANG_TO_COUNTRY[normalized] ?? normalized.toUpperCase();
  }

  if (!countryCode || countryCode.length !== 2 || !/^[A-Z]{2}$/.test(countryCode)) {
    return null;
  }

  const flag = String.fromCodePoint(
    ...countryCode.split("").map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)
  );
  return flag;
}

/**
 * Whole calendar days between `date` and `now` in local time: 0 for any time
 * today, 1 for any time yesterday, however few hours ago that was. Negative
 * for a later day.
 */
export function calendarDaysAgo(date: Date, now = new Date()): number {
  const startOfDay = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  // Round, because a day that crosses a daylight-saving change is 23 or 25 hours long.
  return Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
}
