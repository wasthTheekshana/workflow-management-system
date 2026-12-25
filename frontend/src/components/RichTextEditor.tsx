import { MutableRefObject, useEffect, useRef } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { t } from '../i18n';

interface RichTextEditorProps {
  title: string;
  initialContent: unknown;
  editable: boolean;
  saving?: boolean;
  // Pauses typing, for example while a decision is being sent.
  locked?: boolean;
  onSave?: (content: unknown) => void;
  onChange?: (content: unknown) => void;
  // Holds the text that has not been saved yet, or null. Pass one to save it
  // from outside the editor, and empty it once that text is saved.
  unsavedText?: MutableRefObject<unknown>;
}

export function RichTextEditor({ title, initialContent, editable, saving, locked, onSave, onChange, unsavedText }: RichTextEditorProps) {
  const ownUnsavedText = useRef<unknown>(null);
  const unsaved = unsavedText ?? ownUnsavedText;
  const editor = useEditor({
    extensions: [StarterKit],
    content: (initialContent as object) ?? '',
    editable,
    onUpdate: ({ editor: updatedEditor }) => {
      unsaved.current = updatedEditor.getJSON();
      onChange?.(unsaved.current);
    },
  });

  useEffect(() => {
    const canType = editable && !locked;
    if (editor && editor.isEditable !== canType) {
      editor.setEditable(canType);
    }
  }, [editor, editable, locked]);

  // The editor only reads its content once, so a newer version of the document
  // has to be put in. Never over text the user is still writing.
  useEffect(() => {
    if (editor && (!editable || unsaved.current === null)) {
      unsaved.current = null;
      editor.commands.setContent((initialContent as object) ?? '', { emitUpdate: false });
    }
  }, [editor, editable, initialContent, unsaved]);

  if (!editor) {
    return null;
  }

  return (
    <div className="flex h-full flex-col rounded-panel border border-rule bg-surface">
      <div className="flex items-center justify-between gap-1 overflow-x-auto border-b border-rule p-2">
        <span className="px-2 text-sm font-medium text-ink">{editable ? t('Editing') : t('Viewing')}: {title}</span>
        {editable && onSave && (
          <button
            type="button"
            onClick={() => onSave(editor.getJSON())}
            disabled={saving || locked}
            className="min-h-11 min-w-11 shrink-0 rounded-control bg-accent px-3 text-sm font-medium text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-8 sm:min-w-8"
          >
            {saving ? t('Saving...') : t('Save')}
          </button>
        )}
      </div>
      <div className="prose max-w-none flex-1 overflow-auto p-4">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
