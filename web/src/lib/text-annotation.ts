function escapeHtml(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function decodeHtml(text: string) {
  if (typeof document === "undefined") {
    return text
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, "\"");
  }

  const textarea = document.createElement("textarea");
  textarea.innerHTML = text;
  return textarea.value;
}

function sanitizeNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return escapeHtml(node.textContent || "");
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return "";
  }

  const element = node as HTMLElement;
  const tag = element.tagName.toLowerCase();
  const children = Array.from(element.childNodes).map(sanitizeNode).join("");

  if (tag === "br") return "<br>";
  if (tag === "strong" || tag === "b") return `<strong>${children}</strong>`;
  if (tag === "em" || tag === "i") return `<em>${children}</em>`;
  if (tag === "u") return `<u>${children}</u>`;
  if (tag === "div" || tag === "p") return children ? `${children}<br>` : "<br>";
  if (tag === "span") return children;

  return children;
}

function sanitizeRichText(input: string) {
  if (typeof DOMParser === "undefined") {
    return input;
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(input, "text/html");
  return Array.from(doc.body.childNodes).map(sanitizeNode).join("");
}

export function normalizeTextAnnotationHtml(input: string) {
  const value = input || "";
  if (!/<[a-z][\s\S]*>/i.test(value)) {
    return escapeHtml(value).replace(/\n/g, "<br>");
  }

  return sanitizeRichText(value)
    .replace(/(<br>\s*){3,}/g, "<br><br>")
    .replace(/^(<br>\s*)+|(<br>\s*)+$/g, "");
}

export function extractTextAnnotationPlainText(input: string) {
  return decodeHtml(
    normalizeTextAnnotationHtml(input)
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/?(strong|em|u)>/gi, "")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
