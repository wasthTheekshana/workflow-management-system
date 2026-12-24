import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ContentFormat } from '../api/templateFiles';
import { OnlyOfficeConfig } from '../api/documentEditing';
import { OnlineEditor } from './OnlineEditor';
import { RichTextEditor } from './RichTextEditor';

interface RichTextPanelProps {
  content: unknown;
  editable: boolean;
  saving?: boolean;
  onSave?: (content: unknown) => void;
}

interface DocumentPanelProps {
  format: ContentFormat;
  title: string;
  // Left out until the text has loaded: saving an editor that never received
  // it would replace the document with an empty one.
  richText?: RichTextPanelProps;
  richTextError?: string;
  docxQueryKey?: unknown[];
  fetchDocxConfig?: () => Promise<OnlyOfficeConfig>;
  docxEnabled?: boolean;
  onError?: (message: string) => void;
  onUnsentEditsChange?: (hasUnsentEdits: boolean) => void;
  lockedMessage?: string;
}

function PanelMessage({ tone, children }: { tone: 'muted' | 'error'; children: string }) {
  const toneClass = tone === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-dashed border-gray-300 text-gray-500';
  return (
    <div className={`flex h-full min-h-[60vh] items-center justify-center rounded border text-sm ${toneClass}`}>
      {children}
    </div>
  );
}

export function DocumentPanel({
  format,
  title,
  richText,
  richTextError,
  docxQueryKey,
  fetchDocxConfig,
  docxEnabled = true,
  onError,
  onUnsentEditsChange,
  lockedMessage,
}: DocumentPanelProps) {
  const isDocx = format === 'docx';
  const {
    data: config,
    error,
    isPending,
  } = useQuery({
    queryKey: docxQueryKey ?? ['docxEditConfig', title],
    queryFn: fetchDocxConfig,
    enabled: isDocx && docxEnabled && Boolean(fetchDocxConfig),
    // A new version changes the document key, which reloads the editor. That
    // must follow a user's action, not happen because the window got focus.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  useEffect(() => {
    if (isDocx && error) {
      onError?.('Could not open the editor');
    }
  }, [isDocx, error, onError]);

  if (format === 'richtext') {
    if (richTextError) return <PanelMessage tone="error">{richTextError}</PanelMessage>;
    if (!richText) return <PanelMessage tone="muted">Loading the document…</PanelMessage>;
    return (
      <RichTextEditor
        title={title}
        initialContent={richText.content}
        editable={richText.editable}
        saving={richText.saving}
        onSave={richText.onSave}
      />
    );
  }

  if (!docxEnabled) {
    return <PanelMessage tone="muted">Upload a file to open the document editor.</PanelMessage>;
  }

  if (isPending) {
    return <PanelMessage tone="muted">Loading editor...</PanelMessage>;
  }

  if (error || !config) {
    return <PanelMessage tone="error">Could not load the document editor.</PanelMessage>;
  }

  return (
    <OnlineEditor
      config={config}
      onError={onError ?? (() => {})}
      onUnsentEditsChange={onUnsentEditsChange}
      lockedMessage={lockedMessage}
    />
  );
}
