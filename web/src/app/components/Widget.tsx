"use client";

import { memo, useRef, useEffect, useCallback } from "react";
import WidgetRenderer from "./WidgetRenderer";
import { RichTextEditor } from "./ui/RichTextEditor";
import { RichTextContent } from "./ui/RichTextContent";

const TEXT_WIDGET_SYNC_DELAY_MS = 180;
const MemoizedWidgetRenderer = memo(WidgetRenderer);
MemoizedWidgetRenderer.displayName = "MemoizedWidgetRenderer";

export interface WidgetData {
  id: string;
  title: string;
  description: string;
  code: string;
  html?: string; // legacy — kept for backward compat with localStorage
  type?: "react" | "html" | "text";
  layout: { x: number; y: number; w: number; h: number };
  savedWidgetId?: string | null;
}

interface WidgetProps {
  widget: WidgetData;
  isSelected?: boolean;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
  onSaveTemplate?: (id: string) => void;
  onTextChange?: (id: string, text: string) => void;
  onRuntimeError?: (widgetId: string, error: string, code: string) => void;
  isFixing?: boolean;
  dashboardId?: string;
  serverWidgetState?: Record<string, Record<string, unknown>>;
  shouldAutoFocusText?: boolean;
  onTextAutoFocusDone?: (id: string) => void;
  readOnly?: boolean;
  widgetProxyBaseUrl?: string;
  widgetStorageNamespace?: string;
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
  readOnly,
}: {
  widget: WidgetData;
  isSelected?: boolean;
  onDelete: (id: string) => void;
  onChange?: (id: string, text: string) => void;
  shouldAutoFocus?: boolean;
  onAutoFocusDone?: (id: string) => void;
  readOnly?: boolean;
}) {
  const pendingTextRef = useRef(widget.code);
  const committedTextRef = useRef(widget.code);
  const commitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushPendingChange = useCallback(() => {
    if (commitTimerRef.current) {
      clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }

    const nextText = pendingTextRef.current;
    if (nextText === committedTextRef.current) return;

    committedTextRef.current = nextText;
    onChange?.(widget.id, nextText);
  }, [onChange, widget.id]);

  const scheduleCommit = useCallback(() => {
    if (commitTimerRef.current) clearTimeout(commitTimerRef.current);
    commitTimerRef.current = setTimeout(() => {
      commitTimerRef.current = null;
      const nextText = pendingTextRef.current;
      if (nextText === committedTextRef.current) return;

      committedTextRef.current = nextText;
      onChange?.(widget.id, nextText);
    }, TEXT_WIDGET_SYNC_DELAY_MS);
  }, [onChange, widget.id]);

  const handleChange = useCallback((html: string) => {
    pendingTextRef.current = html;
    scheduleCommit();
  }, [scheduleCommit]);

  const handleAutoFocusDone = useCallback(() => {
    onAutoFocusDone?.(widget.id);
  }, [onAutoFocusDone, widget.id]);

  useEffect(() => {
    if (widget.code === pendingTextRef.current) {
      committedTextRef.current = widget.code;
      return;
    }

    if (pendingTextRef.current !== committedTextRef.current) {
      return;
    }

    pendingTextRef.current = widget.code;
    committedTextRef.current = widget.code;
  }, [widget.code]);

  useEffect(() => () => {
    flushPendingChange();
  }, [flushPendingChange]);

  if (readOnly) {
    return (
      <div className="tw-root tw-root-readonly">
        <RichTextContent content={widget.code} />
      </div>
    );
  }

  return (
    <div className={`tw-root ${isSelected ? "tw-root-selected" : ""}`}>
      <div className={`tw-controls ${isSelected ? "tw-controls-visible" : ""}`}>
        <button
          type="button"
          className="tw-control tw-control-drag"
          data-drag={widget.id}
          aria-label="Move text"
          title="Move text"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
            <circle cx="8" cy="7" r="1.5" />
            <circle cx="16" cy="7" r="1.5" />
            <circle cx="8" cy="12" r="1.5" />
            <circle cx="16" cy="12" r="1.5" />
            <circle cx="8" cy="17" r="1.5" />
            <circle cx="16" cy="17" r="1.5" />
          </svg>
        </button>
        <button className="tw-control" onPointerDown={(e) => e.stopPropagation()} onClick={() => onDelete(widget.id)} title="Delete text">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
      <RichTextEditor
        content={widget.code}
        onChange={handleChange}
        onBlur={flushPendingChange}
        autoFocus={shouldAutoFocus}
        onAutoFocusDone={handleAutoFocusDone}
      />
    </div>
  );
}

const Widget = memo(function Widget({
  widget,
  isSelected,
  onEdit,
  onDelete,
  onSaveTemplate,
  onTextChange,
  onRuntimeError,
  isFixing,
  dashboardId,
  serverWidgetState,
  shouldAutoFocusText,
  onTextAutoFocusDone,
  readOnly,
  widgetProxyBaseUrl,
  widgetStorageNamespace,
}: WidgetProps) {
  const isReact = widget.type === "react" && widget.code;
  const isText = widget.type === "text";

  const handleRuntimeError = useCallback((error: string, code: string) => {
    onRuntimeError?.(widget.id, error, code);
  }, [widget.id, onRuntimeError]);

  return (
    <div className={`w-card ${isText ? "w-card-text" : ""}`}>
      {!isText && (
        <div className={`w-overlay ${isSelected && !readOnly ? "w-overlay-visible" : ""}`}>
          <div className="w-chip" {...(readOnly ? {} : { "data-drag": widget.id })}>
            <span className="w-title">{widget.title}</span>
          </div>
          {!readOnly ? (
            <div className="w-actions" onPointerDown={(e) => e.stopPropagation()}>
              <button onClick={() => onSaveTemplate?.(widget.id)} className="w-action" title="Save for later">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                  <polyline points="17 21 17 13 7 13 7 21" />
                  <polyline points="7 3 7 8 15 8" />
                </svg>
              </button>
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
          ) : null}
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
          readOnly={readOnly}
        />
      ) : isReact ? (
        <MemoizedWidgetRenderer
          code={widget.code}
          widgetId={widget.id}
          dashboardId={dashboardId}
          serverWidgetState={serverWidgetState?.[widget.id]}
          onRuntimeError={handleRuntimeError}
          isFixing={isFixing}
          storageNamespace={widgetStorageNamespace}
          proxyBaseUrl={widgetProxyBaseUrl}
        />
      ) : (
        <IframeWidget html={widget.html || widget.code || ""} />
      )}
    </div>
  );
});

Widget.displayName = "Widget";

export default Widget;
