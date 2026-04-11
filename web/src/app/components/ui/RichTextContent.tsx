"use client";

import DOMPurify from "dompurify";

const ALLOWED_TAGS = [
  "p", "br", "strong", "em", "del", "s", "u",
  "ul", "ol", "li",
  "pre", "code",
  "blockquote",
  "a",
  "h2", "h3",
  "hr",
];

const ALLOWED_ATTR = ["href", "target", "rel"];

function isPlainText(content: string): boolean {
  return !/<[a-z][\s\S]*>/i.test(content);
}

interface RichTextContentProps {
  content: string;
  className?: string;
}

export function RichTextContent({ content, className = "" }: RichTextContentProps) {
  if (!content) return null;

  if (isPlainText(content)) {
    return (
      <div className={`rtc-plain ${className}`}>
        {content}
      </div>
    );
  }

  const sanitized = DOMPurify.sanitize(content, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ADD_ATTR: ["target"],
  });

  return (
    <div
      className={`rich-text-content ${className}`}
      dangerouslySetInnerHTML={{ __html: sanitized }}
    />
  );
}
