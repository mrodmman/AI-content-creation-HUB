import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Film,
  FolderPlus,
  Heart,
  Pencil,
  Send,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type { Collection, MediaAsset, StudioType } from '../../shared/types';
import { api } from '../lib/api';
import { formatBytes, formatCurrency, formatRelativeTime, triggerAssetDownload } from '../lib/utils';
import { Badge, Button, Input, Select } from './ui/primitives';

interface MediaLightboxProps {
  asset: MediaAsset | null;
  collections: Collection[];
  onClose: () => void;
  onUpdated: () => void;
  onReuseSettings?: (asset: MediaAsset) => void;
  onReuseAsInput?: (asset: MediaAsset, targetStudio: StudioType) => void;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export function MediaLightbox({
  asset,
  collections,
  onClose,
  onUpdated,
  onReuseSettings,
  onReuseAsInput,
  onToast,
}: MediaLightboxProps) {
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [sendingTg, setSendingTg] = useState(false);
  const [selectedCollectionId, setSelectedCollectionId] = useState('');

  if (!asset) return null;

  const handleRename = async () => {
    if (!titleDraft.trim()) return;
    try {
      await api.updateAsset(asset.id, { title: titleDraft.trim() });
      setRenaming(false);
      onUpdated();
      onToast('Asset renamed.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Rename failed.', 'error');
    }
  };

  const handleToggleFavorite = async () => {
    try {
      await api.updateAsset(asset.id, { isFavorite: !asset.isFavorite });
      onUpdated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update favorite.', 'error');
    }
  };

  const handleSendTelegram = async () => {
    setSendingTg(true);
    try {
      const res = await api.sendAssetToTelegram(asset.id);
      if (res.ok) {
        onToast('Sent to Telegram successfully.', 'success');
      } else {
        onToast(res.error || 'Telegram delivery failed.', 'error');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Telegram delivery failed.', 'error');
    } finally {
      setSendingTg(false);
    }
  };

  const handleAddCollection = async () => {
    if (!selectedCollectionId) return;
    try {
      await api.addToCollection(selectedCollectionId, asset.id);
      setSelectedCollectionId('');
      onUpdated();
      onToast('Added to collection.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to add to collection.', 'error');
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('Permanently delete this file from private R2 storage?')) return;
    try {
      await api.deleteAsset(asset.id);
      onToast('Deleted from private storage.', 'success');
      onUpdated();
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete asset.', 'error');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 backdrop-blur-md md:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="studio-panel grid max-h-[92vh] w-full max-w-6xl grid-cols-1 overflow-hidden rounded-2xl border border-slate-700/70 lg:grid-cols-[1.45fr_1fr]">
        {/* Left: Full-resolution media stage */}
        <div className="relative flex min-h-[320px] items-center justify-center bg-[#06080d] p-4">
          <button
            type="button"
            onClick={onClose}
            className="absolute right-3 top-3 z-10 rounded-full bg-black/70 p-2 text-slate-300 hover:bg-white/15 hover:text-white lg:hidden cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
          {asset.mediaType === 'video' ? (
            <video
              src={asset.url}
              controls
              autoPlay
              loop
              className="max-h-[78vh] w-full rounded-xl object-contain"
            />
          ) : (
            <img
              src={asset.url}
              alt={asset.title}
              className="max-h-[78vh] w-full rounded-xl object-contain"
            />
          )}
        </div>

        {/* Right: Metadata & studio actions */}
        <div className="flex max-h-[92vh] flex-col border-t border-slate-800 bg-[#10141f] lg:border-l lg:border-t-0">
          <div className="flex items-start justify-between gap-3 border-b border-slate-800 px-5 py-4">
            <div className="min-w-0 flex-1">
              {renaming ? (
                <div className="flex items-center gap-2">
                  <Input
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    className="h-8 text-xs"
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleRename();
                      if (e.key === 'Escape') setRenaming(false);
                    }}
                  />
                  <Button size="xs" variant="primary" onClick={() => void handleRename()}>
                    <Check className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <h3 className="truncate text-base font-semibold text-white">{asset.title}</h3>
                  <button
                    type="button"
                    onClick={() => {
                      setTitleDraft(asset.title);
                      setRenaming(true);
                    }}
                    className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
                    title="Rename asset"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <Badge tone={asset.mediaType === 'video' ? 'blue' : 'violet'}>
                  {asset.mediaType.toUpperCase()}
                </Badge>
                <Badge tone="neutral">{formatBytes(asset.fileSizeBytes)}</Badge>
                <span className="text-[11px] text-slate-500">
                  {formatRelativeTime(asset.createdAt)}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="hidden rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white lg:block cursor-pointer"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            {/* Primary Actions */}
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="primary"
                size="sm"
                onClick={() => triggerAssetDownload(asset.id, asset.originalFilename)}
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </Button>
              <Button
                variant="secondary"
                size="sm"
                loading={sendingTg}
                onClick={() => void handleSendTelegram()}
              >
                <Send className="h-3.5 w-3.5 text-blue-400" />
                Send to Telegram
              </Button>
              <Button variant="outline" size="sm" onClick={() => void handleToggleFavorite()}>
                <Heart
                  className={`h-3.5 w-3.5 ${asset.isFavorite ? 'fill-rose-500 text-rose-500' : ''}`}
                />
                {asset.isFavorite ? 'Favorited' : 'Favorite'}
              </Button>
              <Button variant="danger" size="sm" onClick={() => void handleDelete()}>
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </Button>
            </div>

            {/* Reuse in Studios */}
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Studio Workflow
              </p>
              <div className="flex flex-wrap gap-2">
                {asset.job && onReuseSettings && (
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => {
                      onReuseSettings(asset);
                      onClose();
                    }}
                  >
                    <Sparkles className="h-3.5 w-3.5 text-violet-400" />
                    Reuse Settings
                  </Button>
                )}
                {asset.mediaType === 'image' && onReuseAsInput && (
                  <>
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => {
                        onReuseAsInput(asset, 'video');
                        onClose();
                      }}
                    >
                      <Film className="h-3.5 w-3.5 text-blue-400" />
                      Animate in Video Studio
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => {
                        onReuseAsInput(asset, 'edit');
                        onClose();
                      }}
                    >
                      <Wand2 className="h-3.5 w-3.5 text-violet-400" />
                      Edit / Upscale
                    </Button>
                  </>
                )}
              </div>
            </div>

            {/* Collections */}
            {collections.length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Add to Collection
                </p>
                <div className="flex gap-2">
                  <Select
                    value={selectedCollectionId}
                    onChange={(e) => setSelectedCollectionId(e.target.value)}
                    className="h-8.5 text-xs"
                  >
                    <option value="">Choose collection...</option>
                    {collections.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!selectedCollectionId}
                    onClick={() => void handleAddCollection()}
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                    Add
                  </Button>
                </div>
              </div>
            )}

            {/* Generation Metadata */}
            {asset.job && (
              <div className="space-y-3 rounded-xl border border-slate-800 bg-[#0b0e16] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Generation Metadata
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {asset.job.id.slice(0, 8)}
                  </span>
                </div>

                <div>
                  <p className="text-[11px] text-slate-500">Model</p>
                  <p className="text-sm font-medium text-slate-100">{asset.job.modelDisplayName}</p>
                  <p className="font-mono text-[11px] text-slate-500">
                    {asset.job.modelIdentifier}
                  </p>
                </div>

                {asset.job.prompt && (
                  <div>
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] text-slate-500">Prompt</p>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(asset.job?.prompt || '');
                          onToast('Prompt copied.', 'info');
                        }}
                        className="flex items-center gap-1 text-[11px] text-violet-400 hover:text-violet-300 cursor-pointer"
                      >
                        <Copy className="h-3 w-3" />
                        Copy
                      </button>
                    </div>
                    <p className="mt-1 rounded-lg border border-slate-800/80 bg-[#0f131f] p-2.5 text-xs leading-relaxed text-slate-200">
                      {asset.job.prompt}
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="text-[11px] text-slate-500">Seed</p>
                    <p className="font-mono text-slate-200">
                      {asset.job.seed !== null ? asset.job.seed : 'Random'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500">
                      {asset.job.confirmedCostUsd !== null ? 'Confirmed Cost' : 'Estimated Cost'}
                    </p>
                    <p className="font-mono text-slate-200">
                      {formatCurrency(asset.job.confirmedCostUsd ?? asset.job.estimatedCostUsd)}
                    </p>
                  </div>
                </div>

                <div>
                  <p className="mb-1 text-[11px] text-slate-500">Parameters</p>
                  <pre className="max-h-40 overflow-auto rounded-lg border border-slate-800 bg-[#090c13] p-2.5 font-mono text-[11px] text-slate-300">
                    {JSON.stringify(asset.job.inputParams, null, 2)}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
