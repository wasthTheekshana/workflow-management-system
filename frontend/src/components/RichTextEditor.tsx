import { useEffect } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';

interface RichTextEditorProps {
  title: string;
  initialContent: unknown;
  editable: boolean;
  saving?: boolean;
  onSave?: (content: unknown) => void;
  onChange?: (content: unknown) => void;
}

export function RichTextEditor({ title, initialContent, editable, saving, onSave, onChange }: RichTextEditorProps) {
  const editor = useEditor({
    extensions: [StarterKit],
    content: (initialContent as object) ?? '',
    editable,
    onUpdate: ({ editor: updatedEditor }) => {
      onChange?.(updatedEditor.getJSON());
    },
  });

  useEffect(() => {
    if (editor && editor.isEditable !== editable) {
      editor.setEditable(editable);
    }
  }, [editor, editable]);

  if (!editor) {
    return null;
  }

  return (
    <div className="flex h-full flex-col rounded-panel border border-rule bg-surface">
      <div className="flex items-center justify-between gap-1 overflow-x-auto border-b border-rule p-2">
        <span className="px-2 text-sm font-medium text-ink">{editable ? 'Editing' : 'Viewing'}: {title}</span>
        {editable && onSave && (
          <button
            type="button"
            onClick={() => onSave(editor.getJSON())}
            disabled={saving}
            className="min-h-11 min-w-11 shrink-0 rounded-control bg-accent px-3 text-sm font-medium text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-8 sm:min-w-8"
          >
            {saving ? 'Saving...' : 'Save'}
          </button>
        )}
      </div>
      <div className="prose max-w-none flex-1 overflow-auto p-4">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
