import React, { useRef, useState } from 'react';
import {
  Pencil,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react';
import type { CharacterProfile, StudioModel } from '../../shared/types';
import { api } from '../lib/api';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Select,
  Switch,
  Textarea,
} from '../components/ui/primitives';

interface CharacterProfilesPageProps {
  characters: CharacterProfile[];
  models: StudioModel[];
  onRefresh: () => Promise<void>;
  onUseInStudio: (char: CharacterProfile) => void;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

interface CharacterDraft {
  id?: string;
  name: string;
  description: string;
  preferredModelId: string;
  triggerWord: string;
  defaultParamsText: string;
  appearanceNotes: string;
  clothingStyleNotes: string;
  tattooNotes: string;
  voiceNotes: string;
  isRealPerson: boolean;
  consentConfirmed: boolean;
  consentNotes: string;
}

const EMPTY_DRAFT: CharacterDraft = {
  name: '',
  description: '',
  preferredModelId: '',
  triggerWord: '',
  defaultParamsText: '{}',
  appearanceNotes: '',
  clothingStyleNotes: '',
  tattooNotes: '',
  voiceNotes: '',
  isRealPerson: false,
  consentConfirmed: false,
  consentNotes: '',
};

export function CharacterProfilesPage({
  characters,
  models,
  onRefresh,
  onUseInStudio,
  onToast,
}: CharacterProfilesPageProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [draft, setDraft] = useState<CharacterDraft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [uploadingCharId, setUploadingCharId] = useState<string | null>(null);
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const openCreate = () => {
    setDraft(EMPTY_DRAFT);
    setModalOpen(true);
  };

  const openEdit = (char: CharacterProfile) => {
    setDraft({
      id: char.id,
      name: char.name,
      description: char.description,
      preferredModelId: char.preferredModelId || '',
      triggerWord: char.triggerWord,
      defaultParamsText: JSON.stringify(char.defaultParams ?? {}, null, 2),
      appearanceNotes: char.appearanceNotes,
      clothingStyleNotes: char.clothingStyleNotes,
      tattooNotes: char.tattooNotes,
      voiceNotes: char.voiceNotes,
      isRealPerson: char.isRealPerson,
      consentConfirmed: char.consentConfirmed,
      consentNotes: char.consentNotes,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim()) return;
    if (draft.isRealPerson && !draft.consentConfirmed) {
      onToast(
        'You must confirm explicit authorization and consent for profiles depicting a real person.',
        'error',
      );
      return;
    }

    let parsedParams: Record<string, unknown> = {};
    try {
      const candidate = JSON.parse(draft.defaultParamsText || '{}') as unknown;
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
        throw new Error('Default generation settings must be a JSON object.');
      }
      parsedParams = candidate as Record<string, unknown>;
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Invalid JSON in default parameters.', 'error');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: draft.name.trim(),
        description: draft.description.trim(),
        preferredModelId: draft.preferredModelId || null,
        triggerWord: draft.triggerWord.trim(),
        defaultParams: parsedParams,
        appearanceNotes: draft.appearanceNotes.trim(),
        clothingStyleNotes: draft.clothingStyleNotes.trim(),
        tattooNotes: draft.tattooNotes.trim(),
        voiceNotes: draft.voiceNotes.trim(),
        isRealPerson: draft.isRealPerson,
        consentConfirmed: draft.consentConfirmed,
        consentNotes: draft.consentNotes.trim(),
      };

      if (draft.id) {
        await api.updateCharacter(draft.id, payload);
        onToast('Character profile updated.', 'success');
      } else {
        await api.createCharacter(payload);
        onToast('Character profile created.', 'success');
      }
      await onRefresh();
      setModalOpen(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save character profile.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadReference = async (charId: string, files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingCharId(charId);
    try {
      for (const file of Array.from(files)) {
        const { asset } = await api.uploadMedia(file, 'character_reference', file.name);
        await api.addCharacterReference(charId, asset.id, file.name);
      }
      await onRefresh();
      onToast('Reference image(s) added to character profile.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Reference upload failed.', 'error');
    } finally {
      setUploadingCharId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Character Profiles</h1>
          <p className="mt-1 text-sm text-slate-400">
            Manage authorized characters, LoRA trigger words, style notes, and reference imagery as
            reusable Studio presets.
          </p>
        </div>
        <Button variant="primary" onClick={openCreate}>
          <Plus className="h-4 w-4" />
          New Character Profile
        </Button>
      </div>

      {characters.length === 0 ? (
        <EmptyState
          icon={<UserCheck className="h-6 w-6" />}
          title="No character profiles yet"
          description="Create reusable character presets with trigger words, preferred LoRA models, appearance notes, and reference images."
          action={
            <Button variant="primary" onClick={openCreate}>
              Create Character Profile
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {characters.map((char) => {
            const preferredModel = models.find((m) => m.id === char.preferredModelId);
            return (
              <Card key={char.id} className="flex flex-col justify-between p-5">
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-semibold text-white">{char.name}</h2>
                        {char.triggerWord && (
                          <Badge tone="violet" className="font-mono">
                            {char.triggerWord}
                          </Badge>
                        )}
                        {char.isRealPerson ? (
                          <Badge tone="emerald">
                            <ShieldCheck className="h-3 w-3" /> Authorized Likeness
                          </Badge>
                        ) : (
                          <Badge tone="blue">Original / Fictional</Badge>
                        )}
                      </div>
                      {char.description && (
                        <p className="mt-1 text-xs leading-relaxed text-slate-400">
                          {char.description}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <Button size="xs" variant="ghost" onClick={() => openEdit(char)}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={async () => {
                          if (!window.confirm(`Delete character profile "${char.name}"?`)) return;
                          await api.deleteCharacter(char.id);
                          await onRefresh();
                          onToast('Character profile deleted.', 'info');
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                      </Button>
                    </div>
                  </div>

                  {/* Reference Images */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Reference Images ({char.references.length})
                      </span>
                      <input
                        ref={(el) => {
                          fileInputRefs.current[char.id] = el;
                        }}
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          void handleUploadReference(char.id, e.target.files);
                          e.target.value = '';
                        }}
                      />
                      <Button
                        size="xs"
                        variant="outline"
                        loading={uploadingCharId === char.id}
                        onClick={() => fileInputRefs.current[char.id]?.click()}
                      >
                        <Upload className="h-3 w-3" />
                        Add Reference
                      </Button>
                    </div>

                    {char.references.length > 0 ? (
                      <div className="flex gap-2 overflow-x-auto pb-1">
                        {char.references.map((ref) => (
                          <div
                            key={ref.id}
                            className="group relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-slate-800 bg-[#080a10]"
                          >
                            <img
                              src={ref.url}
                              alt={ref.label || ref.title}
                              className="h-full w-full object-cover"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                await api.deleteCharacterReference(char.id, ref.id);
                                await onRefresh();
                              }}
                              className="absolute right-1 top-1 rounded bg-black/75 p-1 text-rose-300 opacity-0 transition-opacity group-hover:opacity-100 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="rounded-xl border border-dashed border-slate-800 bg-[#0b0e16] px-3 py-3 text-center text-[11px] text-slate-500">
                        No reference images attached yet.
                      </p>
                    )}
                  </div>

                  {/* Notes Grid */}
                  <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-slate-800/80 bg-[#0b0e16] p-3.5 text-xs sm:grid-cols-2">
                    <div>
                      <span className="block text-[10px] uppercase text-slate-500">
                        Preferred Model
                      </span>
                      <span className="text-slate-200">
                        {preferredModel ? preferredModel.displayName : 'Any compatible model'}
                      </span>
                    </div>
                    {char.appearanceNotes && (
                      <div>
                        <span className="block text-[10px] uppercase text-slate-500">Appearance</span>
                        <span className="line-clamp-2 text-slate-300">{char.appearanceNotes}</span>
                      </div>
                    )}
                    {char.clothingStyleNotes && (
                      <div>
                        <span className="block text-[10px] uppercase text-slate-500">
                          Clothing &amp; Style
                        </span>
                        <span className="line-clamp-2 text-slate-300">
                          {char.clothingStyleNotes}
                        </span>
                      </div>
                    )}
                    {char.tattooNotes && (
                      <div>
                        <span className="block text-[10px] uppercase text-slate-500">
                          Tattoo Reference
                        </span>
                        <span className="line-clamp-2 text-slate-300">{char.tattooNotes}</span>
                      </div>
                    )}
                    {char.voiceNotes && (
                      <div className="sm:col-span-2">
                        <span className="block text-[10px] uppercase text-slate-500">
                          Voice Reference (Future Integrations)
                        </span>
                        <span className="line-clamp-2 text-slate-300">{char.voiceNotes}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex justify-end border-t border-slate-800/80 pt-3.5">
                  <Button size="sm" variant="primary" onClick={() => onUseInStudio(char)}>
                    <Sparkles className="h-3.5 w-3.5" />
                    Use Preset in Studio
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Character Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={draft.id ? 'Edit Character Profile' : 'New Character Profile'}
        subtitle="Configure reusable identity notes, trigger words, and authorization metadata"
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Character Name *
              </label>
              <Input
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Model Trigger Word
              </label>
              <Input
                value={draft.triggerWord}
                onChange={(e) => setDraft({ ...draft, triggerWord: e.target.value })}
                placeholder="e.g. NOVAVANCE_STYLE"
              />
            </div>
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
                <option value="">None (use active studio model)</option>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.displayName}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Description</label>
              <Input
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                placeholder="Short summary..."
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Appearance Notes
              </label>
              <Textarea
                rows={2}
                value={draft.appearanceNotes}
                onChange={(e) => setDraft({ ...draft, appearanceNotes: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Clothing &amp; Style Preferences
              </label>
              <Textarea
                rows={2}
                value={draft.clothingStyleNotes}
                onChange={(e) => setDraft({ ...draft, clothingStyleNotes: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Tattoo Reference Notes
              </label>
              <Textarea
                rows={2}
                value={draft.tattooNotes}
                onChange={(e) => setDraft({ ...draft, tattooNotes: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Voice Reference Information
              </label>
              <Textarea
                rows={2}
                value={draft.voiceNotes}
                onChange={(e) => setDraft({ ...draft, voiceNotes: e.target.value })}
                placeholder="Notes for future voice/audio model integrations"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Default Generation Settings (JSON)
            </label>
            <Textarea
              rows={3}
              className="font-mono text-xs"
              value={draft.defaultParamsText}
              onChange={(e) => setDraft({ ...draft, defaultParamsText: e.target.value })}
            />
          </div>

          {/* Authorization & Consent Gate for Real-Person Likenesses */}
          <div className="space-y-3 rounded-xl border border-slate-800 bg-[#0b0e16] p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-slate-200">
                  Depicts a Real Person&apos;s Likeness
                </p>
                <p className="text-[11px] text-slate-400">
                  Real-person likenesses require explicit authorization and documented consent.
                </p>
              </div>
              <Switch
                checked={draft.isRealPerson}
                onCheckedChange={(checked) => setDraft({ ...draft, isRealPerson: checked })}
              />
            </div>

            {draft.isRealPerson && (
              <div className="space-y-2.5 border-t border-slate-800 pt-3">
                <label className="flex items-start gap-2.5 text-xs text-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.consentConfirmed}
                    onChange={(e) =>
                      setDraft({ ...draft, consentConfirmed: e.target.checked })
                    }
                    className="mt-0.5 rounded border-slate-700 accent-violet-500"
                  />
                  <span className="flex items-center gap-1.5">
                    <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
                    I confirm I have explicit written authorization and consent to use this
                    person&apos;s likeness in permitted AI generations.
                  </span>
                </label>
                <Input
                  value={draft.consentNotes}
                  onChange={(e) => setDraft({ ...draft, consentNotes: e.target.value })}
                  placeholder="Consent record / release note (optional)"
                />
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={saving}>
              {draft.id ? 'Save Changes' : 'Create Profile'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
