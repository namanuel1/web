"use client";

import { useState, useRef, useEffect } from "react";

interface PromptBarProps {
  onSubmit: (prompt: string) => void;
  isLoading: boolean;
  thinking: string;
  editingWidgetId: string | null;
  editingWidgetTitle: string | null;
  onCancelEdit: () => void;
}

export default function PromptBar({
  onSubmit,
  isLoading,
  thinking,
  editingWidgetId,
  editingWidgetTitle,
  onCancelEdit,
}: PromptBarProps) {
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const logRef = useRef<HTMLDivElement>(null);

  // Auto-expand when thinking starts, collapse when done
  useEffect(() => {
    if (thinking && isLoading) setExpanded(true);
    if (!isLoading) {
      const t = setTimeout(() => setExpanded(false), 600);
      return () => clearTimeout(t);
    }
  }, [isLoading, !!thinking]);

  // Auto-scroll the thinking log
  useEffect(() => {
    if (logRef.current && expanded) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [thinking, expanded]);

  // Force open when editing
  useEffect(() => {
    if (editingWidgetId) {
      setOpen(true);
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [editingWidgetId]);

  // Cmd+K / Ctrl+K
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setOpen(true);
        setTimeout(() => inputRef.current?.focus(), 60);
      }
      if (e.key === "Escape" && !editingWidgetId) {
        if (expanded) { setExpanded(false); }
        else { setOpen(false); }
      }
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, [editingWidgetId, expanded]);

  // Click outside
  useEffect(() => {
    if (!open) return;
    const fn = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node) && !editingWidgetId && !isLoading) {
        setOpen(false);
        setExpanded(false);
      }
    };
    const t = setTimeout(() => document.addEventListener("mousedown", fn), 80);
    return () => { clearTimeout(t); document.removeEventListener("mousedown", fn); };
  }, [open, editingWidgetId, isLoading]);

  const submit = () => {
    if (!value.trim() || isLoading) return;
    onSubmit(value.trim());
    setValue("");
    if (!editingWidgetId) {
      // Keep open to show thinking
    }
  };

  // Extract just the thinking portion (text before the JSON blob)
  const thinkingText = thinking
    ? thinking.slice(0, thinking.indexOf("{") === -1 ? thinking.length : thinking.indexOf("{")).trim()
    : "";

  if (!open) {
    return (
      <div className="cmd">
        <button className="cmd-pill" onClick={() => { setOpen(true); setTimeout(() => inputRef.current?.focus(), 60); }}>
          <svg className="cmd-pill-plus" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
            <path d="M12 5v14M5 12h14" />
          </svg>
          Create widget...
          <span className="key">⌘K</span>
        </button>
      </div>
    );
  }

  return (
    <div className="cmd" ref={wrapRef}>
      {/* Thinking panel */}
      {isLoading && thinkingText && (
        <div className={`cmd-thinking ${expanded ? "cmd-thinking-expanded" : ""}`}>
          <button
            className="cmd-thinking-toggle"
            onClick={() => setExpanded(!expanded)}
          >
            <div className="cmd-thinking-dot" />
            <span className="cmd-thinking-label">Building widget...</span>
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
              {thinkingText}
            </div>
          )}
        </div>
      )}

      {/* Input bar */}
      <div className="cmd-open">
        {editingWidgetId && (
          <div className="cmd-edit-badge">
            Editing {editingWidgetTitle}
            <button onClick={onCancelEdit}>&times;</button>
          </div>
        )}
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); submit(); }
            if (e.key === "Escape" && !editingWidgetId) {
              if (expanded) setExpanded(false);
              else setOpen(false);
            }
          }}
          placeholder={
            editingWidgetId
              ? `Describe changes to "${editingWidgetTitle}"...`
              : "Describe a widget... e.g. stock chart, news feed, weather"
          }
          className="cmd-input"
          disabled={isLoading}
          autoFocus
        />
        <button
          onClick={submit}
          onMouseDown={(e) => e.preventDefault()}
          disabled={!value.trim() || isLoading}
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
    </div>
  );
}
