"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import PlanPicker from "@/components/billing/PlanPicker";
import PreferencesDrawer from "./PreferencesDrawer";
import { trackEvent } from "@/lib/analytics/client";

export type PromptAttachment = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  content: string;
};

const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_BYTES = 512 * 1024;
const MAX_PDF_ATTACHMENT_BYTES = 8 * 1024 * 1024;
const MAX_SPREADSHEET_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const MAX_ATTACHMENT_CHARS = 30_000;
const MAX_TOTAL_ATTACHMENT_CHARS = 100_000;
const OPEN_PROMPT_EVENT = "modelitt:open-prompt";
const TEXT_FILE_EXTENSIONS = new Set([
  "txt",
  "md",
  "markdown",
  "json",
  "csv",
  "tsv",
  "js",
  "jsx",
  "ts",
  "tsx",
  "html",
  "css",
  "xml",
  "yml",
  "yaml",
  "sql",
  "py",
  "rb",
  "go",
  "rs",
  "java",
  "c",
  "cc",
  "cpp",
  "h",
  "hpp",
  "sh",
  "env",
  "log",
]);

function truncate(text: string, maxChars: number): string {
  return text.length > maxChars
    ? `${text.slice(0, maxChars)}\n...[truncated]`
    : text;
}

function formatFileSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function isTextLikeFile(file: File): boolean {
  if (isPdfFile(file) || isSpreadsheetFile(file)) return false;
  if (file.type.startsWith("text/")) return true;
  if (
    file.type === "application/json" ||
    file.type === "application/xml" ||
    file.type === "text/csv"
  ) {
    return true;
  }
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return TEXT_FILE_EXTENSIONS.has(ext);
}

function isPdfFile(file: File): boolean {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

function isSpreadsheetFile(file: File): boolean {
  return (
    file.type === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    file.type === "application/vnd.ms-excel" ||
    file.name.toLowerCase().endsWith(".xlsx") ||
    file.name.toLowerCase().endsWith(".xls")
  );
}

async function extractPdfText(file: File): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();
  }
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({
    data: buffer,
    useWorkerFetch: false,
    isEvalSupported: false,
  });
  const pdf = await loadingTask.promise;
  const pages: string[] = [];

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const lines = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .map((text) => text.trim())
      .filter(Boolean);

    if (lines.length > 0) {
      pages.push(`Page ${pageNumber}\n${lines.join(" ")}`);
    }

    if (pages.join("\n\n").length >= MAX_ATTACHMENT_CHARS) {
      break;
    }
  }

  await loadingTask.destroy();
  return pages.join("\n\n");
}

async function extractSpreadsheetText(file: File): Promise<string> {
  const XLSX = await import("xlsx");
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array" });
  const sections: string[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const rows = XLSX.utils.sheet_to_json<(string | number | boolean | null)[]>(sheet, {
      header: 1,
      blankrows: false,
      raw: false,
      defval: "",
    });

    const lines = rows
      .map((row) =>
        row
          .map((cell) => String(cell ?? "").trim())
          .filter(Boolean)
          .join(" | "),
      )
      .filter(Boolean);

    if (lines.length > 0) {
      sections.push(`Sheet: ${sheetName}\n${lines.join("\n")}`);
    }

    if (sections.join("\n\n").length >= MAX_ATTACHMENT_CHARS) {
      break;
    }
  }

  return sections.join("\n\n");
}

async function toPromptAttachment(file: File): Promise<PromptAttachment> {
  const isPdf = isPdfFile(file);
  const isSpreadsheet = isSpreadsheetFile(file);

  if (!isPdf && !isSpreadsheet && !isTextLikeFile(file)) {
    throw new Error(`${file.name} is not a supported text file.`);
  }
  const maxBytes = isPdf
    ? MAX_PDF_ATTACHMENT_BYTES
    : isSpreadsheet
    ? MAX_SPREADSHEET_ATTACHMENT_BYTES
    : MAX_ATTACHMENT_BYTES;
  if (file.size > maxBytes) {
    throw new Error(
      isPdf
        ? `${file.name} is too large. Keep PDFs under 8 MB.`
        : isSpreadsheet
        ? `${file.name} is too large. Keep spreadsheets under 5 MB.`
        : `${file.name} is too large. Keep files under 512 KB.`,
    );
  }

  const text = isPdf
    ? await extractPdfText(file)
    : isSpreadsheet
    ? await extractSpreadsheetText(file)
    : await file.text();
  if (/\u0000/.test(text.slice(0, 2048))) {
    throw new Error(`${file.name} appears to be a binary file.`);
  }
  if (!text.trim()) {
    throw new Error(`${file.name} did not contain readable text.`);
  }

  return {
    id: `${file.name}:${file.size}:${file.lastModified}`,
    name: file.name,
    mimeType: file.type || (isPdf
      ? "application/pdf"
      : isSpreadsheet
      ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      : "text/plain"),
    size: file.size,
    content: truncate(text, MAX_ATTACHMENT_CHARS),
  };
}

interface PromptBarProps {
  onSubmit: (prompt: string, attachments: PromptAttachment[]) => void;
  onClarificationSubmit: (answer: string, attachments: PromptAttachment[]) => void;
  isLoading: boolean;
  isAwaitingClarification: boolean;
  hasFailureState: boolean;
  thinking: string;
  editingWidgetId: string | null;
  editingWidgetTitle: string | null;
  onCancelEdit: () => void;
  selectedElementLabel?: string | null;
  onClearSelection?: () => void;
  clarificationQuestion: string | null;
  aiAccessEnabled: boolean;
  aiAccessLoading: boolean;
  aiAccessMessage?: string | null;
  hasUsedTrial?: boolean;
  introSearchAvailable?: boolean;
}

export default function PromptBar({
  onSubmit,
  onClarificationSubmit,
  isLoading,
  isAwaitingClarification,
  hasFailureState,
  thinking,
  editingWidgetId,
  editingWidgetTitle,
  onCancelEdit,
  selectedElementLabel,
  onClearSelection,
  clarificationQuestion,
  aiAccessEnabled,
  aiAccessLoading,
  aiAccessMessage,
  hasUsedTrial = false,
  introSearchAvailable = false,
}: PromptBarProps) {
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [mobileGateOpen, setMobileGateOpen] = useState(false);
  const [attachments, setAttachments] = useState<PromptAttachment[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [isReadingFiles, setIsReadingFiles] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [gateRequested, setGateRequested] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const gateRef = useRef<HTMLDivElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const openedAtRef = useRef(0);
  const hasSelectedContext = Boolean(editingWidgetId || selectedElementLabel);
  const aiLocked = !aiAccessLoading && !aiAccessEnabled;
  const inputDisabled = isLoading || isReadingFiles || aiAccessLoading;

  useEffect(() => {
    setPortalHost(document.body);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const media = window.matchMedia("(max-width: 640px)");
    const updateViewportMode = () => setIsMobileViewport(media.matches);

    updateViewportMode();
    media.addEventListener("change", updateViewportMode);
    return () => media.removeEventListener("change", updateViewportMode);
  }, []);

  useEffect(() => {
    if (isMobileViewport) {
      setOpen(true);
    }
  }, [isMobileViewport]);

  useEffect(() => {
    if (!isMobileViewport || !aiLocked) {
      setMobileGateOpen(false);
    }
  }, [aiLocked, isMobileViewport]);

  useEffect(() => {
    if (!aiLocked) {
      setGateRequested(false);
    }
  }, [aiLocked]);

  useEffect(() => {
    if (preferencesOpen) {
      setMobileGateOpen(false);
    }
  }, [preferencesOpen]);

  const focusInput = useCallback(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
  }, []);

  const openCommandBar = useCallback((sourceSurface: "prompt_pill" | "keyboard_shortcut") => {
    if (!open) {
      trackEvent("prompt_bar_open", {
        source_surface: sourceSurface,
        selected_context: hasSelectedContext,
      });
    }
    openedAtRef.current = Date.now();
    setOpen(true);
    if (aiLocked) {
      setGateRequested(true);
    }
    window.requestAnimationFrame(focusInput);
  }, [aiLocked, focusInput, hasSelectedContext, open]);

  useEffect(() => {
    const openFromOnboarding = () => openCommandBar("prompt_pill");
    window.addEventListener(OPEN_PROMPT_EVENT, openFromOnboarding);
    return () => window.removeEventListener(OPEN_PROMPT_EVENT, openFromOnboarding);
  }, [openCommandBar]);

  // Auto-expand when thinking starts, collapse when done
  useEffect(() => {
    if (thinking && (isLoading || isAwaitingClarification || hasFailureState)) {
      setExpanded(true);
    }
    if (!isLoading && !isAwaitingClarification && !hasFailureState) {
      const t = setTimeout(() => setExpanded(false), 600);
      return () => clearTimeout(t);
    }
  }, [hasFailureState, isAwaitingClarification, isLoading, thinking]);

  // Auto-scroll the thinking log
  useEffect(() => {
    if (logRef.current && expanded) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [thinking, expanded]);

  // Force open when editing
  useEffect(() => {
    if (editingWidgetId || clarificationQuestion) {
      openedAtRef.current = Date.now();
      setOpen(true);
      requestAnimationFrame(() => focusInput());
    }
  }, [clarificationQuestion, editingWidgetId, focusInput]);

  // Cmd+K / Ctrl+K
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        openCommandBar("keyboard_shortcut");
      }
      if (e.key === "Escape" && preferencesOpen) {
        setPreferencesOpen(false);
        return;
      }
      if (e.key === "Escape" && !editingWidgetId && !clarificationQuestion && !isMobileViewport) {
        if (expanded) { setExpanded(false); }
        else { setOpen(false); }
      }
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, [clarificationQuestion, editingWidgetId, expanded, isMobileViewport, openCommandBar, preferencesOpen]);

  // Click outside
  useEffect(() => {
    if (!open || isMobileViewport) return;
    const fn = (e: PointerEvent) => {
      if (Date.now() - openedAtRef.current < 300) return;
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node) && !editingWidgetId && !isLoading) {
        if (clarificationQuestion) return;
        setOpen(false);
        setExpanded(false);
      }
    };
    document.addEventListener("pointerdown", fn);
    return () => { document.removeEventListener("pointerdown", fn); };
  }, [open, clarificationQuestion, editingWidgetId, isLoading, isMobileViewport]);

  useEffect(() => {
    if (!isMobileViewport || !mobileGateOpen) return;

    const fn = (e: PointerEvent) => {
      if (wrapRef.current?.contains(e.target as Node)) return;
      if (gateRef.current?.contains(e.target as Node)) return;
      setMobileGateOpen(false);
    };

    document.addEventListener("pointerdown", fn);
    return () => { document.removeEventListener("pointerdown", fn); };
  }, [isMobileViewport, mobileGateOpen]);

  const submit = () => {
    if (!value.trim() || inputDisabled || aiLocked) return;
    const nextAttachments = attachments;
    if (clarificationQuestion) {
      onClarificationSubmit(value.trim(), nextAttachments);
    } else {
      onSubmit(value.trim(), nextAttachments);
    }
    setValue("");
    setAttachments([]);
    setAttachmentError(null);
    if (!editingWidgetId) {
      // Keep open to show thinking
    }
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((attachment) => attachment.id !== id));
  };

  const addFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setAttachmentError(null);
    setIsReadingFiles(true);

    try {
      const nextFiles = Array.from(fileList).slice(0, MAX_ATTACHMENTS);
      const nextAttachments = await Promise.all(nextFiles.map(toPromptAttachment));
      const merged = [...attachments];
      for (const attachment of nextAttachments) {
        if (merged.some((existing) => existing.id === attachment.id)) {
          continue;
        }
        merged.push(attachment);
      }

      if (merged.length > MAX_ATTACHMENTS) {
        throw new Error(`Attach up to ${MAX_ATTACHMENTS} files at a time.`);
      }

      const totalChars = merged.reduce((sum, attachment) => sum + attachment.content.length, 0);
      if (totalChars > MAX_TOTAL_ATTACHMENT_CHARS) {
        throw new Error("Attached files are too large to send together.");
      }

      setAttachments(merged);
    } catch (error) {
      setAttachmentError(error instanceof Error ? error.message : "Could not read attached files.");
    } finally {
      setIsReadingFiles(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  // Extract just the thinking portion (text before the JSON blob)
  const thinkingText = thinking
    ? thinking.slice(0, thinking.indexOf("{") === -1 ? thinking.length : thinking.indexOf("{")).trim()
    : "";
  const pillLabel = aiAccessLoading
    ? "Checking AI access..."
    : aiLocked
    ? "Open prompt..."
    : introSearchAvailable
    ? "First search included"
    : "Create widget...";
  const showGateCard = aiLocked && (isMobileViewport ? mobileGateOpen : gateRequested);
  const gateCard = (
    <div className="cmd-gate-card">
      {isMobileViewport ? (
        <div className="cmd-gate-mobile-head">
          <div className="cmd-gate-badge">AI Access</div>
          <button
            type="button"
            className="cmd-gate-close"
            onClick={() => setMobileGateOpen(false)}
            aria-label="Close pricing options"
          >
            &times;
          </button>
        </div>
      ) : (
        <div className="cmd-gate-badge">AI Access</div>
      )}
      <div className="cmd-gate-topline">
        {aiAccessMessage || "Choose a plan to unlock AI dashboard features."}
      </div>
      <div className="cmd-gate-subtext">
        Subscribe below to go straight to Stripe checkout.
      </div>
      <div className="mt-4">
        <PlanPicker
          hasUsedTrial={hasUsedTrial}
          checkoutOrigin="dashboard_gate"
          sourceSurface="dashboard_plan_picker"
          ctaName="dashboard_subscribe"
          compact={isMobileViewport}
        />
      </div>
    </div>
  );

  if (!portalHost) return null;

  if (!open && !isMobileViewport) {
    return createPortal(
      <div className="cmd" ref={wrapRef} onPointerDown={(event) => event.stopPropagation()}>
        <button
          type="button"
          className={`cmd-pref ${preferencesOpen ? "cmd-pref-open" : ""}`}
          onClick={() => setPreferencesOpen((current) => !current)}
          aria-label={preferencesOpen ? "Close preferences" : "Open preferences"}
          aria-expanded={preferencesOpen}
          aria-controls="preferences-drawer"
          title="Preferences"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 4.5h9l3.5 3.5V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19V6A1.5 1.5 0 0 1 6 4.5Z" />
            <path d="M15 4.5V8h3.5" />
          </svg>
        </button>
        <button
          className="cmd-pill"
          data-tour-target="prompt-trigger"
          onClick={() => openCommandBar("prompt_pill")}
        >
          <svg className="cmd-pill-plus" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
            <path d="M12 5v14M5 12h14" />
          </svg>
          {pillLabel}
          {!aiLocked && !aiAccessLoading && <span className="key">⌘K</span>}
        </button>
        <PreferencesDrawer isOpen={preferencesOpen} onClose={() => setPreferencesOpen(false)} />
      </div>,
      portalHost,
    );
  }

  return createPortal(
    <>
      <div className={`cmd ${isMobileViewport ? "cmd-mobile" : ""}`} ref={wrapRef} onPointerDown={(event) => event.stopPropagation()}>
      <button
        type="button"
        className={`cmd-pref ${preferencesOpen ? "cmd-pref-open" : ""}`}
        onClick={() => setPreferencesOpen((current) => !current)}
        aria-label={preferencesOpen ? "Close preferences" : "Open preferences"}
        aria-expanded={preferencesOpen}
        aria-controls="preferences-drawer"
        title="Preferences"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 4.5h9l3.5 3.5V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19V6A1.5 1.5 0 0 1 6 4.5Z" />
          <path d="M15 4.5V8h3.5" />
        </svg>
      </button>

      {/* Thinking panel */}
      {(isLoading || isAwaitingClarification || hasFailureState) && (thinkingText || clarificationQuestion) && (
        <div className={`cmd-thinking ${expanded ? "cmd-thinking-expanded" : ""}`}>
          <button
            className="cmd-thinking-toggle"
            onClick={() => setExpanded(!expanded)}
          >
            <div className="cmd-thinking-dot" />
            <span className="cmd-thinking-label">
              {hasFailureState
                ? "Could not complete request"
                : isAwaitingClarification
                ? "Waiting for your answer..."
                : "Building widget..."}
            </span>
            <svg
              className={`cmd-thinking-chevron ${expanded ? "cmd-thinking-chevron-up" : ""}`}
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>
          {expanded && (
            <div className="cmd-thinking-log" ref={logRef}>
              {thinkingText || "The agent needs one clarification before it can continue."}
            </div>
          )}
        </div>
      )}

      <>
        {/* Input bar */}
        <div
          className={`cmd-open ${isDragOver ? "cmd-open-drop" : ""}`}
          data-tour-target="prompt-bar"
          onPointerDownCapture={(event) => {
            if (aiLocked) {
              setGateRequested(true);
            }
            if (isMobileViewport && aiLocked) {
              event.preventDefault();
              setMobileGateOpen(true);
            }
          }}
          onFocusCapture={(event) => {
            if (aiLocked) {
              setGateRequested(true);
            }
            if (isMobileViewport && aiLocked) {
              event.preventDefault();
              inputRef.current?.blur();
              setMobileGateOpen(true);
            }
          }}
          onDragOver={(event) => {
            event.preventDefault();
            if (!inputDisabled) {
              setIsDragOver(true);
            }
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setIsDragOver(false);
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            setIsDragOver(false);
            if (inputDisabled) return;
            void addFiles(event.dataTransfer.files);
          }}
        >
          {(editingWidgetId || selectedElementLabel) && (
            <div className="cmd-edit-badge">
              {editingWidgetId ? editingWidgetTitle : selectedElementLabel}
              <button onClick={editingWidgetId ? onCancelEdit : onClearSelection}>&times;</button>
            </div>
          )}
          {introSearchAvailable && !clarificationQuestion && !editingWidgetId ? (
            <div className="cmd-intro-badge">First search included</div>
          ) : null}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="cmd-file-input"
            onChange={(event) => {
              void addFiles(event.target.files);
            }}
          />
          <button
            type="button"
            className="cmd-attach"
            onClick={() => fileInputRef.current?.click()}
            disabled={inputDisabled}
            title="Attach text files"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21.44 11.05l-8.49 8.49a6 6 0 1 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.82-2.83l8.48-8.48" />
            </svg>
          </button>
          {attachments.length > 0 && (
            <div className="cmd-attachments">
              {attachments.map((attachment) => (
                <div key={attachment.id} className="cmd-attachment-chip">
                  <span className="cmd-attachment-name">{attachment.name}</span>
                  <span className="cmd-attachment-size">{formatFileSize(attachment.size)}</span>
                  <button
                    type="button"
                    className="cmd-attachment-remove"
                    onClick={() => removeAttachment(attachment.id)}
                    aria-label={`Remove ${attachment.name}`}
                  >
                    &times;
                  </button>
                </div>
              ))}
            </div>
          )}
          <input
            ref={inputRef}
            type="text"
            data-tour-target="prompt-input"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); submit(); }
              if (e.key === "Escape" && !editingWidgetId && !clarificationQuestion) {
                if (expanded) setExpanded(false);
                else setOpen(false);
              }
            }}
            placeholder={
              aiAccessLoading
                ? "Checking your plan access..."
                : clarificationQuestion
                ? "Answer the clarification question..."
                : editingWidgetId
                ? "Describe changes..."
                : selectedElementLabel
                ? "Describe a new widget, or refer to the selected element..."
                : aiLocked
                ? "Describe a widget..."
                : introSearchAvailable
                ? "Use your first search... e.g. Tesla stock tracker"
                : "Describe a widget... e.g. news timeline, stock tracker"
            }
            className="cmd-input"
            disabled={inputDisabled}
            readOnly={isMobileViewport && aiLocked}
            autoFocus={!isMobileViewport}
          />
          <button
            onClick={submit}
            onMouseDown={(e) => e.preventDefault()}
            disabled={!value.trim() || inputDisabled || aiLocked}
            className="cmd-go"
          >
            {isLoading ? (
              <div className="cmd-spin" />
            ) : (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="5" y1="12" x2="19" y2="12" />
                <polyline points="12 5 19 12 12 19" />
              </svg>
            )}
          </button>
        </div>
        {!isMobileViewport && showGateCard ? gateCard : null}
        {attachmentError && <div className="cmd-inline-error">{attachmentError}</div>}
      </>

      <PreferencesDrawer isOpen={preferencesOpen} onClose={() => setPreferencesOpen(false)} />
      </div>
      {isMobileViewport && showGateCard ? (
        <div
          ref={gateRef}
          className="cmd-gate-popover"
          onPointerDown={(event) => event.stopPropagation()}
        >
          {gateCard}
        </div>
      ) : null}
    </>,
    portalHost,
  );
}
