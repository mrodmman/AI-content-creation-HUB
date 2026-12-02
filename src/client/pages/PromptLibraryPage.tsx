import React, { useMemo, useState } from 'react';
import {
  BookMarked,
  Copy,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Star,
  Tag,
  Trash2,
} from 'lucide-react';
import type { CharacterProfile, SavedPrompt, StudioModel } from '../../shared/types';
import { api } from '../lib/api';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Select,
  Textarea,
} from '../components/ui/primitives';

interface PromptLibraryPageProps {
  prompts: SavedPrompt[];
  models: StudioModel[];
  characters: CharacterProfile[];
  onRefresh: () => Promise<void>;
  onLoadInStudio: (prompt: SavedPrompt) => void;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

interface PromptDraft {
  id?: string;
  name: string;
  promptText: string;
  negativePrompt: string;
  category: string;
  tagsText: string;
  preferredModelId: string;
  characterProfileId: string;
  savedParamsText: string;
  isFavorite: boolean;
}

const EMPTY_PROMPT: PromptDraft = {
  name: '',
  promptText: '',
  negativePrompt: '',
  category: 'Editorial',
  tagsText: '',
  preferredModelId: '',
  characterProfileId: '',
  savedParamsText: '{}',
  isFavorite: false,
};

export function PromptLibraryPage({
  prompts,
  models,
  characters,
  onRefresh,
  onLoadInStudio,
  onToast,
}: PromptLibraryPageProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [draft, setDraft] = useState<PromptDraft>(EMPTY_PROMPT);
  const [saving, setSaving] = useState(false);

  const categories = useMemo(() => {
    const set = new Set<string>(['Editorial', 'Character', 'Video Motion', 'Product', 'General']);
    for (const p of prompts) set.add(p.category);
    return Array.from(set);
  }, [prompts]);

  const filtered = useMemo(() => {
    return prompts.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (favoritesOnly && !p.isFavorite) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          p.promptText.toLowerCase().includes(q) ||
          p.tags.some((t) => t.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [prompts, categoryFilter, favoritesOnly, search]);

  const openCreate = () => {
    setDraft(EMPTY_PROMPT);
    setModalOpen(true);
  };

  const openEdit = (p: SavedPrompt) => {
    setDraft({
      id: p.id,
      name: p.name,
      promptText: p.promptText,
      negativePrompt: p.negativePrompt,
      category: p.category,
      tagsText: p.tags.join(', '),
      preferredModelId: p.preferredModelId || '',
      characterProfileId: p.characterProfileId || '',
      savedParamsText: JSON.stringify(p.savedParams ?? {}, null, 2),
      isFavorite: p.isFavorite,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim() || !draft.promptText.trim()) return;

    let savedParams: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(draft.savedParamsText || '{}') as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Saved parameters must be a JSON object.');
      }
      savedParams = parsed as Record<string, unknown>;
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Invalid JSON in saved parameters.', 'error');
      return;
    }

    const tags = draft.tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    setSaving(true);
    try {
      const payload = {
        name: draft.name.trim(),
        promptText: draft.promptText.trim(),
        negativePrompt: draft.negativePrompt.trim(),
        category: draft.category.trim() || 'General',
        tags,
        preferredModelId: draft.preferredModelId || null,
        characterProfileId: draft.characterProfileId || null,
        savedParams,
        isFavorite: draft.isFavorite,
      };
      if (draft.id) {
        await api.updatePrompt(draft.id, payload);
        onToast('Prompt updated.', 'success');
      } else {
        await api.createPrompt(payload);
        onToast('Prompt saved to library.', 'success');
      }
      await onRefresh();
      setModalOpen(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save prompt.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Prompt Library</h1>
          <p className="mt-1 text-sm text-slate-400">
            Save, categorize, tag, and duplicate your highest-performing prompts and load them
            straight into any compatible studio.
          </p>
        </div>
        <Button variant="primary" onClick={openCreate}>
          <Plus className="h-4 w-4" />
          New Prompt
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search prompts by name, text, or tag..."
            className="pl-9"
          />
        </div>
        <Select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="w-44"
        >
          <option value="all">All Categories</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </Select>
        <Button
          variant={favoritesOnly ? 'primary' : 'outline'}
          onClick={() => setFavoritesOnly((prev) => !prev)}
        >
          <Star className={`h-4 w-4 ${favoritesOnly ? 'fill-white' : ''}`} />
          Favorites
        </Button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<BookMarked className="h-6 w-6" />}
          title="No saved prompts found"
          description="Save reusable prompt templates linked to your preferred models and character profiles."
          action={
            <Button variant="primary" onClick={openCreate}>
              Create First Prompt
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filtered.map((p) => {
            const model = models.find((m) => m.id === p.preferredModelId);
            const char = characters.find((c) => c.id === p.characterProfileId);
            return (
              <Card key={p.id} className="flex flex-col justify-between p-5">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-semibold text-white">{p.name}</h2>
                        <Badge tone="violet">{p.category}</Badge>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-slate-400">
                        {model && <span>Model: {model.displayName}</span>}
                        {char && <span>• Character: {char.name}</span>}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={async () => {
                        await api.updatePrompt(p.id, { isFavorite: !p.isFavorite });
                        await onRefresh();
                      }}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 cursor-pointer"
                    >
                      <Star
                        className={`h-4 w-4 ${
                          p.isFavorite ? 'fill-amber-400 text-amber-400' : ''
                        }`}
                      />
                    </button>
                  </div>

                  <p className="rounded-xl border border-slate-800/80 bg-[#0b0e16] p-3 text-xs leading-relaxed text-slate-200">
                    {p.promptText}
                  </p>

                  {p.tags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Tag className="h-3 w-3 text-slate-500" />
                      {p.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-md bg-slate-800/80 px-2 py-0.5 text-[10px] text-slate-300"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-800/80 pt-3.5">
                  <Button size="xs" variant="primary" onClick={() => onLoadInStudio(p)}>
                    <Sparkles className="h-3.5 w-3.5" />
                    Load in Studio
                  </Button>
                  <div className="flex items-center gap-1">
                    <Button size="xs" variant="ghost" onClick={() => openEdit(p)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={async () => {
                        await api.duplicatePrompt(p.id);
                        await onRefresh();
                        onToast('Prompt duplicated.', 'success');
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={async () => {
                        if (!window.confirm(`Delete prompt "${p.name}"?`)) return;
                        await api.deletePrompt(p.id);
                        await onRefresh();
                        onToast('Prompt deleted.', 'info');
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={draft.id ? 'Edit Saved Prompt' : 'New Saved Prompt'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Prompt Name *</label>
              <Input
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Category</label>
              <Input
                value={draft.category}
                onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                placeholder="Editorial, Product, Video..."
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Prompt Text *</label>
            <Textarea
              rows={4}
              value={draft.promptText}
              onChange={(e) => setDraft({ ...draft, promptText: e.target.value })}
              required
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Negative Prompt (optional)
            </label>
            <Textarea
              rows={2}
              value={draft.negativePrompt}
              onChange={(e) => setDraft({ ...draft, negativePrompt: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Preferred Model
              </label>
              <Select
                value={draft.preferredModelId}
                onChange={(e) => setDraft({ ...draft, preferredModelId: e.target.value })}
              >
                <option value="">Any compatible model</option>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.displayName}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Character Profile
              </label>
              <Select
                value={draft.characterProfileId}
                onChange={(e) => setDraft({ ...draft, characterProfileId: e.target.value })}
              >
                <option value="">None</option>
                {characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Tags (comma separated)
            </label>
            <Input
              value={draft.tagsText}
              onChange={(e) => setDraft({ ...draft, tagsText: e.target.value })}
              placeholder="cinematic, neon, portrait"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Saved Parameters (JSON)
            </label>
            <Textarea
              rows={3}
              className="font-mono text-xs"
              value={draft.savedParamsText}
              onChange={(e) => setDraft({ ...draft, savedParamsText: e.target.value })}
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={saving}>
              Save Prompt
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
