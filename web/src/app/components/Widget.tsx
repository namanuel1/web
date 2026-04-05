"use client";

import { useRef, useEffect, useCallback, useState, type CSSProperties } from "react";
import WidgetRenderer from "./WidgetRenderer";
import {
  extractTextAnnotationPlainText,
  normalizeTextAnnotationHtml,
} from "@/lib/text-annotation";

export interface WidgetData {
  id: string;
  title: string;
  description: string;
  code: string;
  html?: string; // legacy — kept for backward compat with localStorage
  type?: "react" | "html" | "text";
  layout: { x: number; y: number; w: number; h: number };
}

interface WidgetProps {
  widget: WidgetData;
  isSelected?: boolean;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
  onTextChange?: (id: string, text: string) => void;
  onRuntimeError?: (widgetId: string, error: string, code: string) => void;
  isFixing?: boolean;
  dashboardId?: string;
  serverWidgetState?: Record<string, Record<string, unknown>>;
  shouldAutoFocusText?: boolean;
  onTextAutoFocusDone?: (id: string) => void;
  canvasZoom?: number;
}

/* Legacy iframe renderer for old html-based widgets */
function IframeWidget({ html }: { html: string }) {
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    const doc = iframe.contentDocument;
    if (!doc) return;
    doc.open();
    doc.write(html);
    doc.close();
  }, [html]);

  return (
    <iframe
      ref={iframeRef}
      className="w-frame"
      sandbox="allow-scripts allow-same-origin"
      title="legacy widget"
    />
  );
}

function TextWidget({
  widget,
  isSelected,
  onDelete,
  onChange,
  shouldAutoFocus,
  onAutoFocusDone,
  canvasZoom = 1,
}: {
  widget: WidgetData;
  isSelected?: boolean;
  onDelete: (id: string) => void;
  onChange?: (id: string, text: string) => void;
  shouldAutoFocus?: boolean;
  onAutoFocusDone?: (id: string) => void;
  canvasZoom?: number;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const [hasSelection, setHasSelection] = useState(false);
  const [marks, setMarks] = useState({ bold: false, italic: false, underline: false });

  const syncEditor = useCallback((value: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    const html = normalizeTextAnnotationHtml(value);
    if (editor.innerHTML !== html) {
      editor.innerHTML = html;
    }
  }, []);

  const emitChange = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const html = normalizeTextAnnotationHtml(editor.innerHTML);
    if (editor.innerHTML !== html) {
      editor.innerHTML = html;
    }
    onChange?.(widget.id, html);
  }, [onChange, widget.id]);

  const updateSelectionState = useCallback(() => {
    const editor = editorRef.current;
    const selection = window.getSelection();
    if (!editor || !selection || selection.rangeCount === 0 || !editor.contains(selection.anchorNode)) {
      setHasSelection(false);
      setMarks({ bold: false, italic: false, underline: false });
      return;
    }

    const activeSelection = !selection.isCollapsed && selection.toString().trim().length > 0;
    setHasSelection(activeSelection);
    setMarks({
      bold: document.queryCommandState("bold"),
      italic: document.queryCommandState("italic"),
      underline: document.queryCommandState("underline"),
    });
  }, []);

  const applyCommand = useCallback((command: "bold" | "italic" | "underline") => {
    editorRef.current?.focus();
    document.execCommand(command, false);
    emitChange();
    updateSelectionState();
  }, [emitChange, updateSelectionState]);

  useEffect(() => {
    syncEditor(widget.code || "");
  }, [syncEditor, widget.code]);

  useEffect(() => {
    if (!shouldAutoFocus) return;
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    const selection = window.getSelection();
    if (selection) {
      const range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    onAutoFocusDone?.(widget.id);
  }, [onAutoFocusDone, shouldAutoFocus, widget.id]);

  useEffect(() => {
    const handleSelectionChange = () => updateSelectionState();
    document.addEventListener("selectionchange", handleSelectionChange);
    return () => document.removeEventListener("selectionchange", handleSelectionChange);
  }, [updateSelectionState]);

  const uiScale = Number.isFinite(canvasZoom) && canvasZoom > 0 ? 1 / canvasZoom : 1;
  const hasContent = extractTextAnnotationPlainText(widget.code || "").length > 0;

  return (
    <div
      className={`tw-root ${isSelected ? "tw-root-selected" : ""}`}
      style={{ "--tw-ui-scale": String(uiScale) } as CSSProperties}
    >
      <div className={`tw-formatbar ${hasSelection ? "tw-formatbar-visible" : ""}`} onPointerDown={(e) => e.stopPropagation()}>
        <button
          type="button"
          className={`tw-formatbtn ${marks.bold ? "tw-formatbtn-active" : ""}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyCommand("bold")}
          title="Bold"
        >
          B
        </button>
        <button
          type="button"
          className={`tw-formatbtn ${marks.italic ? "tw-formatbtn-active" : ""}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyCommand("italic")}
          title="Italic"
        >
          I
        </button>
        <button
          type="button"
          className={`tw-formatbtn ${marks.underline ? "tw-formatbtn-active" : ""}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyCommand("underline")}
          title="Underline"
        >
          U
        </button>
      </div>
      <div className={`tw-controls ${isSelected ? "tw-controls-visible" : ""}`}>
        <button className="tw-control" onPointerDown={(e) => e.stopPropagation()} onClick={() => onDelete(widget.id)} title="Delete text">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
      <div
        ref={editorRef}
        className={`tw-input tw-editor ${hasContent ? "" : "tw-editor-empty"}`}
        contentEditable
        suppressContentEditableWarning
        data-placeholder="Type here"
        onInput={emitChange}
        onBlur={() => {
          emitChange();
          setHasSelection(false);
          setMarks({ bold: false, italic: false, underline: false });
        }}
        onPaste={(e) => {
          e.preventDefault();
          const text = e.clipboardData.getData("text/plain");
          document.execCommand("insertText", false, text);
          emitChange();
        }}
        spellCheck={false}
      />
    </div>
  );
}

export default function Widget({
  widget,
  isSelected,
  onEdit,
  onDelete,
  onTextChange,
  onRuntimeError,
  isFixing,
  dashboardId,
  serverWidgetState,
  shouldAutoFocusText,
  onTextAutoFocusDone,
  canvasZoom,
}: WidgetProps) {
  const isReact = widget.type === "react" && widget.code;
  const isText = widget.type === "text";

  const handleRuntimeError = useCallback((error: string, code: string) => {
    onRuntimeError?.(widget.id, error, code);
  }, [widget.id, onRuntimeError]);

  return (
    <div className={`w-card ${isText ? "w-card-text" : ""}`}>
      {!isText && (
        <div className={`w-overlay ${isSelected ? "w-overlay-visible" : ""}`}>
          <div className="w-chip" data-drag={widget.id}>
            <span className="w-title">{widget.title}</span>
          </div>
          <div className="w-actions" onPointerDown={(e) => e.stopPropagation()}>
            <button onClick={() => onEdit(widget.id)} className="w-action" title="Edit widget">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
              </svg>
            </button>
            <button onClick={() => onDelete(widget.id)} className="w-action w-action-del" title="Delete">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
        </div>
      )}

      {isText ? (
        <TextWidget
          widget={widget}
          isSelected={isSelected}
          onDelete={onDelete}
          onChange={onTextChange}
          shouldAutoFocus={shouldAutoFocusText}
          onAutoFocusDone={onTextAutoFocusDone}
          canvasZoom={canvasZoom}
        />
      ) : isReact ? (
        <WidgetRenderer
          code={widget.code}
          widgetId={widget.id}
          dashboardId={dashboardId}
          serverWidgetState={serverWidgetState?.[widget.id]}
          onRuntimeError={handleRuntimeError}
          isFixing={isFixing}
        />
      ) : (
        <IframeWidget html={widget.html || widget.code || ""} />
      )}
    </div>
  );
}
