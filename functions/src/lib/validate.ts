export function validateString(
  val: unknown,
  fieldName: string,
  maxLen = 10000,
): string | null {
  if (typeof val !== "string") return `${fieldName} must be a string`;
  if (val.length > maxLen) return `${fieldName} exceeds max length of ${maxLen}`;
  return null;
}

export function validateId(val: unknown, fieldName: string): string | null {
  if (typeof val !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(val)) {
    return `${fieldName} must be alphanumeric (dashes/underscores allowed), max 128 chars`;
  }
  return null;
}
