import { useEffect, useId, useRef } from 'react';
import { OnlyOfficeConfig } from '../api/documentEditing';
import { t } from '../i18n';

declare global {
  interface Window {
    DocsAPI?: {
      DocEditor: new (
        containerId: string,
        config: OnlyOfficeConfig & { events: { onDocumentStateChange: (event: { data: boolean }) => void } },
      ) => { destroyEditor: () => void };
    };
  }
}

const DOCUMENT_SERVER_URL = import.meta.env.VITE_ONLYOFFICE_DOCUMENT_SERVER_URL as string;

let apiScriptPromise: Promise<void> | null = null;

function loadOnlyOfficeApi(): Promise<void> {
  if (window.DocsAPI) {
    return Promise.resolve();
  }
  if (!apiScriptPromise) {
    apiScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = `${DOCUMENT_SERVER_URL}/web-apps/apps/api/documents/api.js`;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error(t('Failed to load the document editor')));
      document.body.appendChild(script);
    });
  }
  return apiScriptPromise;
}

interface OnlineEditorProps {
  config: OnlyOfficeConfig;
  onError: (message: string) => void;
  // True from the first keystroke until the editor has sent it to its server.
  onUnsentEditsChange?: (hasUnsentEdits: boolean) => void;
  // Set while a decision is being sent: anything typed now would miss it.
  lockedMessage?: string;
}

export function OnlineEditor({ config, onError, onUnsentEditsChange, lockedMessage }: OnlineEditorProps) {
  const containerId = `oo-editor-${useId().replace(/:/g, '')}`;
  const editorRef = useRef<{ destroyEditor: () => void } | null>(null);

  useEffect(() => {
    let cancelled = false;

    loadOnlyOfficeApi()
      .then(() => {
        if (cancelled || !window.DocsAPI) return;
        editorRef.current = new window.DocsAPI.DocEditor(containerId, {
          ...config,
          events: {
            onDocumentStateChange: (event) => {
              if (!cancelled) onUnsentEditsChange?.(event.data);
            },
          },
        });
      })
      .catch(() => onError(t('Could not load the document editor. Is the editor service running?')));

    return () => {
      cancelled = true;
      editorRef.current?.destroyEditor();
      editorRef.current = null;
      onUnsentEditsChange?.(false);
    };
    // Re-run only if the resource being edited actually changes (its key
    // changes every save), not on every parent re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.document.key]);

  return (
    <div className="flex h-full flex-col rounded-panel border border-rule bg-surface">
      <div className="flex gap-1 overflow-x-auto border-b border-rule p-2">
        <span className="px-2 text-sm font-medium text-ink">
          {config.editorConfig.mode === 'edit' ? t('Editing') : t('Viewing')}: {config.document.title}
        </span>
      </div>
      <div className="relative flex h-full min-h-0 flex-1 flex-col">
        <div id={containerId} className="h-full min-h-0 flex-1" />
        {lockedMessage && (
          <div role="status" className="absolute inset-0 z-10 flex items-center justify-center bg-surface/70 p-4 text-center font-medium text-ink">
            {lockedMessage}
          </div>
        )}
      </div>
    </div>
  );
}
