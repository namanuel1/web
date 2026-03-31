"use client";

import { useState } from "react";

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  apiKey: string;
  onSave: (apiKey: string) => void;
}

export default function SettingsModal({
  isOpen,
  onClose,
  apiKey,
  onSave,
}: SettingsModalProps) {
  const [key, setKey] = useState(apiKey);

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <h2 className="modal-title">Settings</h2>

        <div className="modal-field">
          <label className="modal-label">Claude API Key or OAuth Token</label>
          <input
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="sk-ant-... or OAuth token"
            className="modal-input"
          />
          <p className="modal-hint">
            Supports API keys (sk-ant-...) and Claude Code OAuth tokens.
            Stored locally in your browser only.
          </p>
        </div>

        <div className="modal-actions">
          <button onClick={onClose} className="modal-btn modal-btn-cancel">
            Cancel
          </button>
          <button
            onClick={() => {
              onSave(key);
              onClose();
            }}
            className="modal-btn modal-btn-save"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
