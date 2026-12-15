/**
 * Shared validation helpers used across API routes and server actions.
 */

export const SLUG_REGEX = /^[a-z0-9-]+$/;

export const VALID_STATUSES = ["draft", "reviewed", "published"] as const;
export type ValidStatus = (typeof VALID_STATUSES)[number];

export const VALID_CONFIDENCES = ["low", "medium", "high"] as const;
export type ValidConfidence = (typeof VALID_CONFIDENCES)[number];

export const QUERY_LIMITS = {
  maxSearchLength: 256,
  maxSlugLength: 100,
} as const;

/**
 * Shared security limits for article content.
 * Defined before sanitizeAuthorName so it can be used as a default param.
 */
export const ARTICLE_LIMITS = {
  maxContentSize: 1024 * 1024, // 1 MB
  maxTitleLength: 200,
  maxExcerptLength: 500,
  maxAuthorNameLength: 100,
} as const;

export function isValidStatus(value: string): value is ValidStatus {
  return (VALID_STATUSES as readonly string[]).includes(value);
}

export function isValidConfidence(value: string): value is ValidConfidence {
  return (VALID_CONFIDENCES as readonly string[]).includes(value);
}

/**
 * Derive an excerpt from markdown content by stripping formatting characters.
 * Strips markdown BEFORE truncating so the result respects maxLength of actual text.
 */
export function deriveExcerpt(content: string, maxLength = 160): string {
  return content
    .replace(/[#*`_>\-\[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

/**
 * Validate and normalize a slug.
 */
export function validateSlug(slug: string): { ok: true; slug: string } | { ok: false; error: string } {
  const trimmed = slug.trim();
  if (!trimmed) {
    return { ok: false, error: "Slug is required" };
  }
  if (trimmed.length > QUERY_LIMITS.maxSlugLength) {
    return { ok: false, error: `Slug exceeds maximum length of ${QUERY_LIMITS.maxSlugLength} characters` };
  }
  if (!SLUG_REGEX.test(trimmed)) {
    return { ok: false, error: "Slug must be lowercase alphanumeric with hyphens only" };
  }
  return { ok: true, slug: trimmed };
}

// Drop complete tags while retaining their inner text. Ignore delimiters
// inside quoted attribute values, e.g. <span title="a < b">.
export function plainTextLabel(value: string): string {
  let text = "";
  let start = 0;
  let tagStart = -1;
  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    if (char === "<") {
      tagStart = i;
    } else if (tagStart !== -1 && char === "=") {
      let next = i + 1;
      while (next < value.length && /\s/.test(value[next])) next++;
      const quote = value[next];
      if (quote === '"' || quote === "'") {
        const end = value.indexOf(quote, next + 1);
        if (end !== -1) i = end;
      }
    } else if (tagStart !== -1 && char === ">") {
      text += value.slice(start, tagStart);
      start = i + 1;
      tagStart = -1;
    }
  }
  // Malformed or unfinished tags must never leave a delimiter in the label.
  return (text + value.slice(start)).replace(/[<>]/g, "").trim();
}

export function sanitizeAuthorName(
  raw: string | undefined | null,
  maxLength: number = ARTICLE_LIMITS.maxAuthorNameLength
): string {
  if (typeof raw !== "string") return "";
  return plainTextLabel(raw).slice(0, maxLength);
}

/**
 * Validate and normalize a search query string.
 * Trims whitespace and enforces max length to prevent oversized FTS queries.
 */
export function validateSearchQuery(
  q: string | null
): { ok: true; query: string } | { ok: false; error: string } {
  if (!q) return { ok: true, query: "" };
  const trimmed = q.trim();
  if (trimmed.length > QUERY_LIMITS.maxSearchLength) {
    return {
      ok: false,
      error: `Query exceeds maximum length of ${QUERY_LIMITS.maxSearchLength} characters`,
    };
  }
  return { ok: true, query: trimmed };
}
