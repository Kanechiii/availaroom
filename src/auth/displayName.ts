import type { AuthUser } from "./types";

// Profile metadata is display-only and may be user-editable. Never use it for access decisions.
export function cleanDisplayName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.includes("@")) return undefined;
  return Array.from(cleaned).slice(0, 120).join("");
}

export function providerDisplayName(...sources: unknown[]): string | undefined {
  for (const source of sources) {
    if (!source || typeof source !== "object" || Array.isArray(source)) continue;
    const metadata = source as Record<string, unknown>;
    for (const key of ["full_name", "name", "display_name", "displayName"]) {
      const name = cleanDisplayName(metadata[key]);
      if (name) return name;
    }
    const combined = cleanDisplayName(
      [cleanDisplayName(metadata.given_name ?? metadata.first_name),
        cleanDisplayName(metadata.family_name ?? metadata.last_name)]
        .filter(Boolean).join(" "),
    );
    if (combined) return combined;
  }
  return undefined;
}

export function profileDisplayName(user: AuthUser | null, cachedName: unknown, fallbackName: string): string {
  if (!user) return fallbackName;
  const cached = cleanDisplayName(cachedName);
  const emailAlias = cleanDisplayName(user.email?.split("@")[0]);
  // Older builds saved the email alias or a placeholder name along with other profile preferences.
  // Ignore those defaults, but preserve deliberate local edits.
  if (cached && cached.toLowerCase() !== emailAlias?.toLowerCase() && cached !== fallbackName) {
    return cached;
  }
  return cleanDisplayName(user.displayName) ?? "AvailaRoom user";
}
