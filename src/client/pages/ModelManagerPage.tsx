import React, { useMemo, useState } from 'react';
import {
  Code2,
  Copy,
  Download,
  ExternalLink,
  Layers,
  Pencil,
  Power,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { parseModelInputSchema } from '../../shared/schemaParser';
import { MODEL_CATEGORIES, type ModelCategory, type StudioModel } from '../../shared/types';
import { api } from '../lib/api';
import { formatCurrency, formatRelativeTime } from '../lib/utils';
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

interface ModelManagerPageProps {
  models: StudioModel[];
  mockModeActive: boolean;
  onRefreshModels: () => Promise<void>;
  onOpenInStudio: (model: StudioModel) => void;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

const QUICK_IMPORT_SUGGESTIONS = [
  'black-forest-labs/flux-dev',
  'black-forest-labs/flux-schnell',
  'minimax/video-01',
  'ideogram-ai/ideogram-v3-turbo',
];

export function ModelManagerPage({
  models,
  mockModeActive,
  onRefreshModels,
  onOpenInStudio,
  onToast,
}: ModelManagerPageProps) {
  const [importSource, setImportSource] = useState('');
  const [importCategory, setImportCategory] = useState<string>('');
  const [importDisplayName, setImportDisplayName] = useState('');
  const [importCost, setImportCost] = useState('');
  const [importing, setImporting] = useState(false);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  const [editingModel, setEditingModel] = useState<StudioModel | null>(null);
  const [editDraft, setEditDraft] = useState<{
    displayName: string;
    description: string;
    category: ModelCategory;
    estimatedCostUsd: string;
    pricingUnit: string;
  } | null>(null);

  const [inspectSchemaModel, setInspectSchemaModel] = useState<StudioModel | null>(null);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);

  const filteredModels = useMemo(() => {
    return models.filter((m) => {
      if (categoryFilter !== 'all' && m.category !== categoryFilter) return false;
      if (favoritesOnly && !m.isFavorite) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          m.displayName.toLowerCase().includes(q) ||
          m.identifier.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [models, categoryFilter, favoritesOnly, search]);

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importSource.trim()) return;
    setImporting(true);
    try {
      const costVal = importCost.trim() ? Number.parseFloat(importCost) : undefined;
      const res = await api.importModel({
        source: importSource.trim(),
        displayName: importDisplayName.trim() || undefined,
        category: (importCategory || undefined) as ModelCategory | undefined,
        estimatedCostUsd: costVal !== undefined && Number.isFinite(costVal) ? costVal : undefined,
      });
      await onRefreshModels();
      setImportSource('');
      setImportDisplayName('');
      setImportCategory('');
      setImportCost('');
      onToast(
        res.importedFromMock
          ? `Imported "${res.model.displayName}" using Demo schema.`
          : `Imported "${res.model.displayName}" live from Replicate API.`,
        'success',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Model import failed.', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleRefreshVersion = async (model: StudioModel) => {
    setRefreshingId(model.id);
    try {
      const res = await api.refreshModelVersion(model.id, true);
      await onRefreshModels();
      onToast(
        res.versionChanged
          ? `Updated "${model.displayName}" to latest version while preserving your saved settings.`
          : `"${model.displayName}" is already on the latest version (saved settings preserved).`,
        'success',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Version refresh failed.', 'error');
    } finally {
      setRefreshingId(null);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingModel || !editDraft) return;
    try {
      const cost = editDraft.estimatedCostUsd.trim()
        ? Number.parseFloat(editDraft.estimatedCostUsd)
        : null;
      await api.updateModel(editingModel.id, {
        displayName: editDraft.displayName.trim(),
        description: editDraft.description.trim(),
        category: editDraft.category,
        estimatedCostUsd: cost !== null && Number.isFinite(cost) ? cost : null,
        pricingUnit: editDraft.pricingUnit.trim() || 'per_run',
      });
      await onRefreshModels();
      setEditingModel(null);
      setEditDraft(null);
      onToast('Model configuration saved.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update model.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Dynamic Model Manager</h1>
        <p className="mt-1 text-sm text-slate-400">
          Import any public, private, or custom-trained LoRA Replicate model by URL or identifier.
          Input schemas are fetched automatically via the official Replicate API.
        </p>
      </div>

      {/* Importer Card */}
      <Card className="p-5 md:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Download className="h-4.5 w-4.5 text-violet-400" />
            <h2 className="text-base font-semibold text-white">Import Model from Replicate</h2>
          </div>
          {mockModeActive && (
            <Badge tone="amber">Demo Mode: Imports simulated schema until REPLICATE_API_TOKEN is set</Badge>
          )}
        </div>

        <form onSubmit={handleImport} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[2fr_1fr_1fr_140px]">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Replicate URL or owner/model Identifier *
              </label>
              <Input
                value={importSource}
                onChange={(e) => setImportSource(e.target.value)}
                placeholder="https://replicate.com/owner/model or owner/model[:version]"
                required
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Display Name (optional)
              </label>
              <Input
                value={importDisplayName}
                onChange={(e) => setImportDisplayName(e.target.value)}
                placeholder="Auto from Replicate"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Category (optional)
              </label>
              <Select value={importCategory} onChange={(e) => setImportCategory(e.target.value)}>
                <option value="">Auto-detect from schema</option>
                {MODEL_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Est. Cost (USD)
              </label>
              <Input
                type="number"
                step="0.001"
                min="0"
                value={importCost}
                onChange={(e) => setImportCost(e.target.value)}
                placeholder="0.04"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500">Quick fill:</span>
              {QUICK_IMPORT_SUGGESTIONS.map((slug) => (
                <button
                  key={slug}
                  type="button"
                  onClick={() => setImportSource(slug)}
                  className="rounded-md border border-slate-800 bg-[#0c0f17] px-2 py-0.5 font-mono text-[11px] text-slate-300 hover:border-violet-500/50 hover:text-violet-200 cursor-pointer"
                >
                  {slug}
                </button>
              ))}
            </div>

            <Button type="submit" variant="primary" loading={importing}>
              <Sparkles className="h-4 w-4" />
              Fetch Metadata &amp; Import
            </Button>
          </div>
        </form>
      </Card>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search models by name, owner/model, or description..."
            className="pl-9"
          />
        </div>
        <Select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="w-48"
        >
          <option value="all">All Categories</option>
          {MODEL_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </Select>
        <Button
          variant={favoritesOnly ? 'primary' : 'outline'}
          size="md"
          onClick={() => setFavoritesOnly((prev) => !prev)}
        >
          <Star className={`h-4 w-4 ${favoritesOnly ? 'fill-white' : ''}`} />
          Favorites
        </Button>
      </div>

      {/* Models Grid */}
      {filteredModels.length === 0 ? (
        <EmptyState
          icon={<Layers className="h-6 w-6" />}
          title="No models match your filters"
          description="Import a Replicate model above or clear your active search filters."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filteredModels.map((model) => {
            const parsed = parseModelInputSchema(model.inputSchema);
            return (
              <Card
                key={model.id}
                className={`flex flex-col justify-between p-5 transition-opacity ${
                  !model.isEnabled ? 'opacity-60' : ''
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-white">{model.displayName}</h3>
                        <Badge tone="violet">
                          {MODEL_CATEGORIES.find((c) => c.value === model.category)?.label ||
                            model.category}
                        </Badge>
                        {model.isMock && <Badge tone="amber">Demo</Badge>}
                        {!model.isEnabled && <Badge tone="rose">Disabled</Badge>}
                      </div>
                      <p className="mt-0.5 font-mono text-xs text-slate-400">{model.identifier}</p>
                    </div>

                    <button
                      type="button"
                      onClick={async () => {
                        await api.updateModel(model.id, { isFavorite: !model.isFavorite });
                        await onRefreshModels();
                      }}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 cursor-pointer"
                      title="Toggle favorite"
                    >
                      <Star
                        className={`h-4.5 w-4.5 ${
                          model.isFavorite ? 'fill-amber-400 text-amber-400' : ''
                        }`}
                      />
                    </button>
                  </div>

                  {model.description && (
                    <p className="line-clamp-2 text-xs leading-relaxed text-slate-300">
                      {model.description}
                    </p>
                  )}

                  <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-800/80 bg-[#0b0e16] p-3 text-xs">
                    <div>
                      <span className="block text-[10px] uppercase text-slate-500">Schema Inputs</span>
                      <span className="font-mono font-medium text-slate-200">
                        {parsed.fields.length} params
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] uppercase text-slate-500">Est. Pricing</span>
                      <span className="font-mono font-medium text-violet-300">
                        {model.estimatedCostUsd !== null
                          ? `${formatCurrency(model.estimatedCostUsd)} / ${model.pricingUnit.replace('per_', '')}`
                          : 'Unlisted'}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] uppercase text-slate-500">Last Used</span>
                      <span className="text-slate-300">{formatRelativeTime(model.lastUsedAt)}</span>
                    </div>
                  </div>

                  {model.currentVersionId && (
                    <p className="truncate font-mono text-[10px] text-slate-500">
                      Version: {model.currentVersionId}
                    </p>
                  )}
                </div>

                {/* Actions */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      size="xs"
                      variant="primary"
                      disabled={!model.isEnabled}
                      onClick={() => onOpenInStudio(model)}
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open in Studio
                    </Button>
                    <Button
                      size="xs"
                      variant="secondary"
                      loading={refreshingId === model.id}
                      onClick={() => void handleRefreshVersion(model)}
                      title="Manually check latest Replicate version without overwriting saved config"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Refresh Version
                    </Button>
                  </div>

                  <div className="flex items-center gap-1">
                    <Button
                      size="xs"
                      variant="ghost"
                      title="Edit model"
                      onClick={() => {
                        setEditingModel(model);
                        setEditDraft({
                          displayName: model.displayName,
                          description: model.description,
                          category: model.category,
                          estimatedCostUsd:
                            model.estimatedCostUsd !== null ? String(model.estimatedCostUsd) : '',
                          pricingUnit: model.pricingUnit,
                        });
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      title="Inspect OpenAPI Schema"
                      onClick={() => setInspectSchemaModel(model)}
                    >
                      <Code2 className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      title="Duplicate model"
                      onClick={async () => {
                        await api.duplicateModel(model.id);
                        await onRefreshModels();
                        onToast('Model duplicated.', 'success');
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      title={model.isEnabled ? 'Disable model' : 'Enable model'}
                      onClick={async () => {
                        await api.updateModel(model.id, { isEnabled: !model.isEnabled });
                        await onRefreshModels();
                      }}
                    >
                      <Power
                        className={`h-3.5 w-3.5 ${
                          model.isEnabled ? 'text-emerald-400' : 'text-slate-500'
                        }`}
                      />
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      title="Remove model"
                      onClick={async () => {
                        if (!window.confirm(`Remove "${model.displayName}" from Model Manager?`)) {
                          return;
                        }
                        await api.deleteModel(model.id);
                        await onRefreshModels();
                        onToast('Model removed.', 'info');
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

      {/* Edit Model Modal */}
      <Modal
        open={Boolean(editingModel && editDraft)}
        onClose={() => {
          setEditingModel(null);
          setEditDraft(null);
        }}
        title={`Edit Model — ${editingModel?.displayName || ''}`}
        subtitle={editingModel?.identifier}
      >
        {editDraft && (
          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Display Name</label>
              <Input
                value={editDraft.displayName}
                onChange={(e) => setEditDraft({ ...editDraft, displayName: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Category</label>
                <Select
                  value={editDraft.category}
                  onChange={(e) =>
                    setEditDraft({ ...editDraft, category: e.target.value as ModelCategory })
                  }
                >
                  {MODEL_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Est. Cost (USD)
                </label>
                <Input
                  type="number"
                  step="0.0001"
                  min="0"
                  value={editDraft.estimatedCostUsd}
                  onChange={(e) => setEditDraft({ ...editDraft, estimatedCostUsd: e.target.value })}
                  placeholder="Leave blank if unknown"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Pricing Unit</label>
                <Input
                  value={editDraft.pricingUnit}
                  onChange={(e) => setEditDraft({ ...editDraft, pricingUnit: e.target.value })}
                  placeholder="per_image"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Description</label>
              <Textarea
                rows={3}
                value={editDraft.description}
                onChange={(e) => setEditDraft({ ...editDraft, description: e.target.value })}
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                onClick={() => {
                  setEditingModel(null);
                  setEditDraft(null);
                }}
              >
                Cancel
              </Button>
              <Button variant="primary" onClick={() => void handleSaveEdit()}>
                Save Changes
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Inspect Schema Modal */}
      <Modal
        open={Boolean(inspectSchemaModel)}
        onClose={() => setInspectSchemaModel(null)}
        title={`OpenAPI Input Schema — ${inspectSchemaModel?.displayName || ''}`}
        subtitle={inspectSchemaModel?.identifier}
        maxWidth="max-w-3xl"
      >
        <pre className="max-h-[65vh] overflow-auto rounded-xl border border-slate-800 bg-[#07090f] p-4 font-mono text-xs text-slate-300">
          {JSON.stringify(inspectSchemaModel?.inputSchema ?? {}, null, 2)}
        </pre>
      </Modal>
    </div>
  );
}
