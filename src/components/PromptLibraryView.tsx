import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  BookMarked,
  Clock,
  Loader2,
  Pencil,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import type { SavedPrompt } from '../../shared/types';
import { ConfirmDialog } from './ConfirmDialog';

interface PromptLibraryViewProps {
  prompts: SavedPrompt[];
  loading: boolean;
  error: string | null;
  onCreatePrompt: (input: {
    name: string;
    description: string;
    promptText: string;
  }) => Promise<void>;
  onUpdatePrompt: (
    promptId: string,
    input: { name: string; description: string; promptText: string }
  ) => Promise<void>;
  onDeletePrompt: (promptId: string) => Promise<void>;
  onUsePrompt: (prompt: SavedPrompt) => void;
}

export function PromptLibraryView({
  prompts,
  loading,
  error,
  onCreatePrompt,
  onUpdatePrompt,
  onDeletePrompt,
  onUsePrompt,
}: PromptLibraryViewProps) {
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<SavedPrompt | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [promptText, setPromptText] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleting, setDeleting] = useState<SavedPrompt | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setPromptText('');
    setFormError(null);
    setShowForm(true);
  };

  const openEdit = (prompt: SavedPrompt) => {
    setEditing(prompt);
    setName(prompt.name);
    setDescription(prompt.description);
    setPromptText(prompt.promptText);
    setFormError(null);
    setShowForm(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !promptText.trim()) return;
    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        name: name.trim(),
        description: description.trim(),
        promptText: promptText.trim(),
      };
      if (editing) {
        await onUpdatePrompt(editing.id, payload);
      } else {
        await onCreatePrompt(payload);
      }
      setShowForm(false);
      setEditing(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save prompt.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    setIsDeleting(true);
    try {
      await onDeletePrompt(deleting.id);
      setDeleting(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-navy-900">Prompt Library</h2>
          <p className="text-xs text-slate-500">
            Save reusable verification prompts in Firestore. Editing a saved prompt never alters
            exact prompts preserved in completed verification sessions.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-navy-800"
        >
          <Plus className="h-4 w-4" />
          New Prompt
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-navy-200 bg-white p-5 shadow-sm"
        >
          <h3 className="text-sm font-semibold text-navy-900">
            {editing ? 'Edit Saved Prompt' : 'Create Reusable Prompt'}
          </h3>
          {formError && <p className="mt-2 text-xs text-rose-600">{formError}</p>}

          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="prompt-name" className="block text-xs font-medium text-slate-700">
                  Prompt Name *
                </label>
                <input
                  id="prompt-name"
                  type="text"
                  required
                  maxLength={120}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Check Constitutional Restrictions"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-600/15"
                />
              </div>
              <div>
                <label htmlFor="prompt-desc" className="block text-xs font-medium text-slate-700">
                  Short Description
                </label>
                <input
                  id="prompt-desc"
                  type="text"
                  maxLength={500}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="When and how to use this prompt..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-600/15"
                />
              </div>
            </div>

            <div>
              <label htmlFor="prompt-text" className="block text-xs font-medium text-slate-700">
                Exact Prompt Text *
              </label>
              <textarea
                id="prompt-text"
                rows={4}
                required
                maxLength={4000}
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                placeholder="Write the exact question or verification instructions to save..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-600/15"
              />
            </div>
          </div>

          <div className="mt-4 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditing(null);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim() || !promptText.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-navy-800 disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {editing ? 'Update Prompt' : 'Save Prompt'}
            </button>
          </div>
        </form>
      )}

      {loading && prompts.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white py-16 shadow-sm">
          <Loader2 className="h-6 w-6 animate-spin text-navy-700" />
          <p className="mt-2.5 text-xs text-slate-500">Loading saved prompts...</p>
        </div>
      ) : prompts.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center shadow-sm">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-navy-50 text-navy-700">
            <BookMarked className="h-5 w-5" />
          </div>
          <h3 className="mt-3 text-sm font-semibold text-navy-900">No Saved Prompts Yet</h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
            Build a library of standard audit questions or verification instructions to reuse
            consistently across documents and projects.
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-medium text-white hover:bg-navy-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Save Your First Prompt
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {prompts.map((prompt) => (
            <article
              key={prompt.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-navy-900">{prompt.name}</h3>
                    {prompt.description && (
                      <p className="mt-0.5 text-xs text-slate-500">{prompt.description}</p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(prompt)}
                      className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-navy-800"
                      title="Edit prompt"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleting(prompt)}
                      className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Delete prompt"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-3 rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700 whitespace-pre-wrap">
                  {prompt.promptText}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <div className="flex items-center gap-1 text-[11px] text-slate-400">
                  <Clock className="h-3 w-3" />
                  <span>
                    Updated {new Date(prompt.updatedAt).toLocaleDateString()} · Created{' '}
                    {new Date(prompt.createdAt).toLocaleDateString()}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onUsePrompt(prompt)}
                  className="inline-flex items-center gap-1 rounded-lg bg-navy-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-navy-800"
                >
                  <Play className="h-3 w-3" />
                  Use Prompt
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete Saved Prompt?"
        description={
          deleting
            ? `Delete "${deleting.name}" from your Prompt Library? Any completed verification sessions that previously used this prompt will still preserve the exact prompt text they ran with.`
            : ''
        }
        confirmLabel="Delete Prompt"
        isLoading={isDeleting}
        onCancel={() => setDeleting(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
