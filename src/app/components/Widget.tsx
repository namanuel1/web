"use client";

import { useRef, useEffect, useCallback } from "react";
import WidgetRenderer from "./WidgetRenderer";

export interface WidgetData {
  id: string;
  title: string;
  description: string;
  code: string;
  html?: string; // legacy — kept for backward compat with localStorage
  type?: "react" | "html";
  layout: { x: number; y: number; w: number; h: number };
}

interface WidgetProps {
  widget: WidgetData;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
  onRuntimeError?: (widgetId: string, error: string, code: string) => void;
  isFixing?: boolean;
  dashboardId?: string;
  serverWidgetState?: Record<string, Record<string, unknown>>;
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

export default function Widget({ widget, onEdit, onDelete, onRuntimeError, isFixing, dashboardId, serverWidgetState }: WidgetProps) {
  const isReact = widget.type === "react" && widget.code;

  const handleRuntimeError = useCallback((error: string, code: string) => {
    onRuntimeError?.(widget.id, error, code);
  }, [widget.id, onRuntimeError]);

  return (
    <div className="w-card">
      <div className="w-bar" data-drag={widget.id}>
        <div className="w-bar-left">
          <svg className="w-grip" width="6" height="10" viewBox="0 0 6 10" fill="currentColor">
            <circle cx="1" cy="1.5" r=".8" />
            <circle cx="5" cy="1.5" r=".8" />
            <circle cx="1" cy="5" r=".8" />
            <circle cx="5" cy="5" r=".8" />
            <circle cx="1" cy="8.5" r=".8" />
            <circle cx="5" cy="8.5" r=".8" />
          </svg>
          <span className="w-title">{widget.title}</span>
        </div>
        <div className="w-actions" onPointerDown={(e) => e.stopPropagation()}>
          <button onClick={() => onEdit(widget.id)} className="w-action" title="Edit">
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

      {isReact ? (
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
