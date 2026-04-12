"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { apiDelete, apiGet, apiPut } from "@/lib/api-client";

export type PreferenceApiKey = {
  name: string;
  value: string;
};

export type PreferenceFile = {
  id: string;
  title: string;
  markdown: string;
  apiKeys: PreferenceApiKey[];
};

interface PreferencesDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

type PreferencesResponse = {
  preferences: PreferenceFile[];
};

const DEFAULT_MARKDOWN = (title: string) => [
  `# ${title}`,
  "",
  "## What This API Is For",
  "- ",
  "",
  "## Base URL",
  "```txt",
  "https://api.example.com",
  "```",
  "",
  "## Authentication",
  "- Describe exactly where the saved key goes",
  "- Use YOUR_API_KEY in examples and describe where the key belongs",
  "",
  "## Request Example",
  "```http",
  "GET /endpoint",
  "Authorization: YOUR_API_KEY",
  "```",
  "",
  "## Notes",
  "- ",
].join("\n");

function sanitizeKeyName(value: string): string {
  return value
    .trimStart()
    .replace(/\s+/g, "_")
    .replace(/[^A-Za-z0-9_-]/g, "");
}

function createPreferenceDraft(index: number): PreferenceFile {
  const id = `pref_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const title = index === 0 ? "New API" : `API ${index + 1}`;

  return {
    id,
    title,
    markdown: DEFAULT_MARKDOWN(title),
    apiKeys: [{ name: "default", value: "" }],
  };
}

function inferTitleFromMarkdown(markdown: string): string {
  const heading = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim();
  return heading || "";
}

function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "untitled-api";
}

function normalizePreferenceKeys(input: unknown): PreferenceApiKey[] {
  if (!Array.isArray(input)) return [];

  return input
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const candidate = item as Record<string, unknown>;
      const name = typeof candidate.name === "string" ? candidate.name.trim() : "";
      const value = typeof candidate.value === "string" ? candidate.value : "";
      if (!name && !value) return null;
      return { name: name || "default", value };
    })
    .filter((item): item is PreferenceApiKey => item !== null)
    .slice(0, 8);
}

function normalizePreferences(input: unknown): PreferenceFile[] {
  if (!Array.isArray(input)) return [];

  return input
    .map((item, index) => {
      if (!item || typeof item !== "object") return null;

      const candidate = item as Record<string, unknown>;
      const markdown = typeof candidate.markdown === "string" ? candidate.markdown : "";
      const title = typeof candidate.title === "string" && candidate.title.trim()
        ? candidate.title.trim()
        : inferTitleFromMarkdown(markdown) || `API ${index + 1}`;

      return {
        id: typeof candidate.id === "string" && candidate.id.trim() ? candidate.id.trim() : `pref_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        title,
        markdown,
        apiKeys: normalizePreferenceKeys(candidate.apiKeys),
      };
    })
    .filter((item): item is PreferenceFile => item !== null)
    .slice(0, 32);
}

function serializePreferences(files: PreferenceFile[]): string {
  return JSON.stringify(files);
}

function deserializePreferences(snapshot: string): PreferenceFile[] {
  return normalizePreferences(JSON.parse(snapshot || "[]"));
}

export default function PreferencesDrawer({ isOpen, onClose }: PreferencesDrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [files, setFiles] = useState<PreferenceFile[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [baseline, setBaseline] = useState("");

  const isMutating = saving || deletingFileId !== null;
  const activeFile = useMemo(
    () => files.find((file) => file.id === activeId) ?? null,
    [activeId, files],
  );
  const dirty = useMemo(() => serializePreferences(files) !== baseline, [baseline, files]);
  const activeFileName = activeFile ? `${slugify(activeFile.title)}.md` : "preferences.md";
  const statusLabel = loading
    ? "Loading"
    : isMutating
    ? "Saving"
    : dirty
    ? "Unsaved"
    : "Saved";

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;

    const load = async () => {
      setLoading(true);
      setError(null);

      try {
        const response = await apiGet<PreferencesResponse>("/preferences");
        if (cancelled) return;

        const normalized = normalizePreferences(response.preferences);
        setFiles(normalized);
        setActiveId(normalized[0]?.id ?? null);
        setBaseline(serializePreferences(normalized));
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load preferences");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (panelRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest(".cmd-pref")) return;
      onClose();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!activeId) return;
    if (files.some((file) => file.id === activeId)) return;
    setActiveId(files[0]?.id ?? null);
  }, [activeId, files]);

  const updateActiveFile = (updater: (file: PreferenceFile) => PreferenceFile) => {
    if (!activeFile) return;
    setFiles((current) => current.map((file) => (file.id === activeFile.id ? updater(file) : file)));
  };

  const addFile = () => {
    const next = createPreferenceDraft(files.length);
    setFiles((current) => [...current, next]);
    setActiveId(next.id);
  };

  const addKey = () => {
    updateActiveFile((file) => ({
      ...file,
      apiKeys: [...file.apiKeys, { name: "default", value: "" }],
    }));
  };

  const removeFileLocally = (fileId: string) => {
    const index = files.findIndex((file) => file.id === fileId);
    if (index === -1) return;

    const next = files.filter((file) => file.id !== fileId);
    setFiles(next);
    setError(null);

    if (activeId === fileId) {
      const nextActive = next[index] ?? next[index - 1] ?? null;
      setActiveId(nextActive?.id ?? null);
    }
  };

  const removeFile = async (fileId: string) => {
    const persistedFiles = deserializePreferences(baseline);
    const existsOnServer = persistedFiles.some((file) => file.id === fileId);

    if (!existsOnServer) {
      removeFileLocally(fileId);
      return;
    }

    setDeletingFileId(fileId);
    setError(null);

    try {
      const response = await apiDelete<PreferencesResponse>(`/preferences/${encodeURIComponent(fileId)}`);
      const normalized = normalizePreferences(response.preferences);
      setBaseline(serializePreferences(normalized));
      removeFileLocally(fileId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove preference");
    } finally {
      setDeletingFileId(null);
    }
  };

  const removeKey = (index: number) => {
    updateActiveFile((file) => ({
      ...file,
      apiKeys: file.apiKeys.filter((_, keyIndex) => keyIndex !== index),
    }));
  };

  const reset = () => {
    const snapshot = deserializePreferences(baseline);
    setFiles(snapshot);
    setActiveId((current) => {
      if (current && snapshot.some((file) => file.id === current)) {
        return current;
      }
      return snapshot[0]?.id ?? null;
    });
    setError(null);
  };

  const save = async () => {
    setSaving(true);
    setError(null);

    try {
      const nextFiles = files.map((file, index) => {
        const title = file.title.trim() || inferTitleFromMarkdown(file.markdown) || `API ${index + 1}`;
        return {
          ...file,
          title,
          markdown: file.markdown,
          apiKeys: file.apiKeys.map((key) => ({
            name: key.name.trim() || "default",
            value: key.value,
          })),
        };
      });

      const response = await apiPut<PreferencesResponse>("/preferences", {
        preferences: nextFiles,
      });

      const normalized = normalizePreferences(response.preferences);
      setFiles(normalized);
      setActiveId((current) => {
        if (current && normalized.some((file) => file.id === current)) {
          return current;
        }
        return normalized[0]?.id ?? null;
      });
      setBaseline(serializePreferences(normalized));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save preferences");
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="preferences-panel" aria-hidden={!isOpen}>
      <div
        id="preferences-drawer"
        ref={panelRef}
        className="preferences-shell"
        role="dialog"
        aria-label="Preferences editor"
      >
        <aside className="preferences-sidebar">
          <div className="preferences-sidebar-head">
            <div className="preferences-sidebar-title">Files</div>
            <button type="button" className="preferences-add-file" onClick={addFile} aria-label="New file" disabled={loading || isMutating}>
              +
            </button>
          </div>

          <div className="preferences-file-list">
            {files.length === 0 ? (
              <div className="preferences-empty">No files.</div>
            ) : (
              files.map((file) => {
                const isActive = file.id === activeId;

                return (
                  <div key={file.id} className="preferences-file-row">
                    <button
                      type="button"
                      className={`preferences-file ${isActive ? "preferences-file-active" : ""}`}
                      onClick={() => {
                        setActiveId(file.id);
                      }}
                    >
                      <span className="preferences-file-icon" aria-hidden="true">
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M6 4.5h9l3.5 3.5V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19V6A1.5 1.5 0 0 1 6 4.5Z" />
                          <path d="M15 4.5V8h3.5" />
                        </svg>
                      </span>
                      <span className="preferences-file-copy">
                        <span className="preferences-file-title">{file.title}</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="preferences-file-remove"
                      onClick={() => {
                        void removeFile(file.id);
                      }}
                      aria-label={`Remove ${file.title}`}
                      title={`Remove ${file.title}`}
                      disabled={loading || isMutating}
                    >
                      &times;
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        <section className="preferences-editor">
          <div className="preferences-editor-head">
            <div className="preferences-filename">{activeFileName}</div>

            <div className="preferences-editor-actions">
              <span className={`preferences-status ${dirty ? "preferences-status-dirty" : ""}`}>
                {statusLabel}
              </span>
              <button type="button" className="preferences-close" onClick={onClose} aria-label="Close preferences">
                &times;
              </button>
            </div>
          </div>

          {error && <div className="preferences-error">{error}</div>}

          {loading ? (
            <div className="preferences-empty preferences-empty-editor">Loading preferences...</div>
          ) : activeFile ? (
            <div className="preferences-editor-body">
              <div className="preferences-meta-grid">
                <label className="preferences-field">
                  <span>Name</span>
                  <input
                    type="text"
                    value={activeFile.title}
                    onChange={(event) => {
                      const next = event.target.value;
                      updateActiveFile((file) => ({
                        ...file,
                        title: next,
                      }));
                    }}
                    placeholder="Alpha Vantage"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </label>
              </div>

              <label className="preferences-field preferences-markdown-field">
                <span>Markdown</span>
                <textarea
                  value={activeFile.markdown}
                  onChange={(event) => {
                    const next = event.target.value;
                    updateActiveFile((file) => ({
                      ...file,
                      markdown: next,
                      title: file.title.trim() || inferTitleFromMarkdown(next) || file.title,
                    }));
                  }}
                  placeholder={DEFAULT_MARKDOWN("New API")}
                  spellCheck={false}
                />
              </label>

              <section className="preferences-secret">
                <div className="preferences-secret-head">
                  <div className="preferences-secret-title">API Keys</div>
                  <div className="preferences-secret-badge">{activeFile.apiKeys.length}</div>
                </div>

                <div className="preferences-secret-lockbox">
                  <div className="preferences-secret-unlocked">
                    <div className="preferences-key-list">
                      {activeFile.apiKeys.length === 0 ? (
                        <div className="preferences-empty preferences-empty-keys">No keys.</div>
                      ) : (
                        activeFile.apiKeys.map((key, index) => (
                          <div key={`${activeFile.id}-key-${index}`} className="preferences-key-row">
                            <input
                              type="text"
                              value={key.name}
                              onChange={(event) => {
                                const next = sanitizeKeyName(event.target.value);
                                updateActiveFile((file) => ({
                                  ...file,
                                  apiKeys: file.apiKeys.map((item, keyIndex) =>
                                    keyIndex === index ? { ...item, name: next } : item,
                                  ),
                                }));
                              }}
                              placeholder="default"
                              autoComplete="off"
                            />
                            <input
                              type="text"
                              value={key.value}
                              onChange={(event) => {
                                const next = event.target.value;
                                updateActiveFile((file) => ({
                                  ...file,
                                  apiKeys: file.apiKeys.map((item, keyIndex) =>
                                    keyIndex === index ? { ...item, value: next } : item,
                                  ),
                                }));
                              }}
                              placeholder="API key value"
                              autoComplete="off"
                              spellCheck={false}
                            />
                            <button type="button" className="preferences-key-remove" onClick={() => removeKey(index)}>
                              &times;
                            </button>
                          </div>
                        ))
                      )}
                    </div>

                    <button type="button" className="preferences-add-key" onClick={addKey}>
                      +
                    </button>
                  </div>
                </div>
              </section>

              <div className="preferences-footer">
                <div className="preferences-footer-actions">
                  <button
                    type="button"
                    className="preferences-secondary"
                    onClick={reset}
                    disabled={!dirty || loading || isMutating}
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    className="preferences-primary"
                    onClick={save}
                    disabled={isMutating || loading || !dirty}
                  >
                    {saving ? "Saving..." : "Save"}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="preferences-empty preferences-empty-editor">
                <div className="preferences-empty-title">{files.length === 0 ? "No files" : "Select a file"}</div>
                <button type="button" className="preferences-primary preferences-empty-action" onClick={addFile} disabled={loading || isMutating}>
                  New file
                </button>
              </div>
              <div className="preferences-footer">
                <div className="preferences-footer-actions">
                  <button
                    type="button"
                    className="preferences-secondary"
                    onClick={reset}
                    disabled={!dirty || loading || isMutating}
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    className="preferences-primary"
                    onClick={save}
                    disabled={isMutating || loading || !dirty}
                  >
                    {saving ? "Saving..." : "Save"}
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
