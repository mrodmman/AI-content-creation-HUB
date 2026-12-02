import React, { useEffect, useState } from 'react';
import {
  CheckSquare,
  Download,
  Film,
  FolderPlus,
  Heart,
  Image as ImageIcon,
  Plus,
  Search,
  Send,
  Square,
  Trash2,
} from 'lucide-react';
import type { Collection, MediaAsset, StudioModel, StudioType } from '../../shared/types';
import { api } from '../lib/api';
import { cn, formatBytes, formatRelativeTime, triggerAssetDownload } from '../lib/utils';
import { MediaLightbox } from '../components/MediaLightbox';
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

interface GalleryPageProps {
  models: StudioModel[];
  collections: Collection[];
  onRefreshCollections: () => Promise<void>;
  onReuseSettings: (asset: MediaAsset) => void;
  onReuseAsInput: (asset: MediaAsset, targetStudio: StudioType) => void;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export function GalleryPage({
  models,
  collections,
  onRefreshCollections,
  onReuseSettings,
  onReuseAsInput,
  onToast,
}: GalleryPageProps) {
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [q, setQ] = useState('');
  const [mediaType, setMediaType] = useState<'all' | 'image' | 'video'>('all');
  const [modelId, setModelId] = useState('all');
  const [collectionId, setCollectionId] = useState('all');
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Selection & Modals
  const [bulkMode, setBulkMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkCollectionId, setBulkCollectionId] = useState('');
  const [lightboxAsset, setLightboxAsset] = useState<MediaAsset | null>(null);
  const [newCollectionOpen, setNewCollectionOpen] = useState(false);
  const [collectionName, setCollectionName] = useState('');
  const [collectionDesc, setCollectionDesc] = useState('');

  const loadGallery = async () => {
    setLoading(true);
    try {
      const res = await api.listGallery({
        q: q.trim() || undefined,
        mediaType,
        modelId,
        collectionId,
        favoriteOnly,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        limit: 120,
      });
      setAssets(res.assets);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load gallery.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadGallery();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [q, mediaType, modelId, collectionId, favoriteOnly, dateFrom, dateTo]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleBulkAction = async (
    action: 'delete' | 'favorite' | 'unfavorite' | 'add-to-collection' | 'send-telegram',
  ) => {
    if (selectedIds.length === 0) return;
    if (
      action === 'delete' &&
      !window.confirm(`Permanently delete ${selectedIds.length} item(s) from private R2 storage?`)
    ) {
      return;
    }
    try {
      await api.bulkGalleryAction({
        action,
        assetIds: selectedIds,
        collectionId: action === 'add-to-collection' ? bulkCollectionId : undefined,
      });
      onToast(`Applied "${action}" to ${selectedIds.length} item(s).`, 'success');
      setSelectedIds([]);
      await Promise.all([loadGallery(), onRefreshCollections()]);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Bulk action failed.', 'error');
    }
  };

  const handleBulkDownload = () => {
    selectedIds.forEach((id, idx) => {
      const asset = assets.find((a) => a.id === id);
      window.setTimeout(() => {
        triggerAssetDownload(id, asset?.originalFilename);
      }, idx * 250);
    });
  };

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectionName.trim()) return;
    try {
      await api.createCollection({
        name: collectionName.trim(),
        description: collectionDesc.trim(),
      });
      setCollectionName('');
      setCollectionDesc('');
      setNewCollectionOpen(false);
      await onRefreshCollections();
      onToast('Collection created.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create collection.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Private Media Gallery</h1>
          <p className="mt-1 text-sm text-slate-400">
            All generated images and videos archived in your private Cloudflare R2 bucket.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={bulkMode ? 'primary' : 'outline'}
            onClick={() => {
              setBulkMode((prev) => !prev);
              setSelectedIds([]);
            }}
          >
            <CheckSquare className="h-4 w-4" />
            {bulkMode ? `Selecting (${selectedIds.length})` : 'Bulk Select'}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setNewCollectionOpen(true)}>
            <Plus className="h-4 w-4 text-violet-400" />
            New Collection
          </Button>
        </div>
      </div>

      {/* Collections Strip */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setCollectionId('all')}
          className={cn(
            'rounded-xl border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer',
            collectionId === 'all'
              ? 'border-violet-500/70 bg-violet-500/15 text-violet-100'
              : 'border-slate-800 bg-[#0e121b] text-slate-300 hover:border-slate-700',
          )}
        >
          All Media
        </button>
        {collections.map((col) => (
          <button
            key={col.id}
            type="button"
            onClick={() => setCollectionId(col.id)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer',
              collectionId === col.id
                ? 'border-violet-500/70 bg-violet-500/15 text-violet-100'
                : 'border-slate-800 bg-[#0e121b] text-slate-300 hover:border-slate-700',
            )}
          >
            <span>{col.name}</span>
            <span className="font-mono text-[10px] text-slate-500">{col.itemCount}</span>
          </button>
        ))}
      </div>

      {/* Filter Bar */}
      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search titles, prompts, models..."
              className="pl-9"
            />
          </div>

          <Select
            value={mediaType}
            onChange={(e) => setMediaType(e.target.value as 'all' | 'image' | 'video')}
          >
            <option value="all">All Media Types</option>
            <option value="image">Images Only</option>
            <option value="video">Videos Only</option>
          </Select>

          <Select value={modelId} onChange={(e) => setModelId(e.target.value)}>
            <option value="all">All Models</option>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.displayName}
              </option>
            ))}
          </Select>

          <Input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            title="From date"
          />

          <div className="flex items-center gap-2">
            <Input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              title="To date"
            />
            <Button
              type="button"
              size="icon"
              variant={favoriteOnly ? 'primary' : 'outline'}
              onClick={() => setFavoriteOnly((prev) => !prev)}
              title="Favorites only"
            >
              <Heart className={`h-4 w-4 ${favoriteOnly ? 'fill-white' : ''}`} />
            </Button>
          </div>
        </div>
      </Card>

      {/* Bulk Toolbar */}
      {bulkMode && selectedIds.length > 0 && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-violet-500/40 bg-violet-950/20 p-3.5">
          <span className="text-xs font-semibold text-violet-200">
            {selectedIds.length} item{selectedIds.length > 1 ? 's' : ''} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="xs" variant="secondary" onClick={handleBulkDownload}>
              <Download className="h-3.5 w-3.5" />
              Download
            </Button>
            <Button
              size="xs"
              variant="secondary"
              onClick={() => void handleBulkAction('send-telegram')}
            >
              <Send className="h-3.5 w-3.5 text-blue-400" />
              Send to Telegram
            </Button>
            <Button size="xs" variant="secondary" onClick={() => void handleBulkAction('favorite')}>
              <Heart className="h-3.5 w-3.5 text-rose-400" />
              Favorite
            </Button>
            {collections.length > 0 && (
              <div className="flex items-center gap-1.5">
                <Select
                  value={bulkCollectionId}
                  onChange={(e) => setBulkCollectionId(e.target.value)}
                  className="h-7 w-36 text-xs"
                >
                  <option value="">Collection...</option>
                  {collections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
                <Button
                  size="xs"
                  variant="secondary"
                  disabled={!bulkCollectionId}
                  onClick={() => void handleBulkAction('add-to-collection')}
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  Add
                </Button>
              </div>
            )}
            <Button size="xs" variant="danger" onClick={() => void handleBulkAction('delete')}>
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </Button>
          </div>
        </Card>
      )}

      {/* Responsive Media Grid */}
      {loading ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="aspect-square animate-pulse rounded-2xl border border-slate-800 bg-[#121622]"
            />
          ))}
        </div>
      ) : assets.length === 0 ? (
        <EmptyState
          icon={<ImageIcon className="h-6 w-6" />}
          title="No media assets found"
          description="Generate media in Image Studio or Video Studio, or adjust your active filters."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
          {assets.map((asset) => {
            const isSelected = selectedIds.includes(asset.id);
            return (
              <div
                key={asset.id}
                onClick={() => {
                  if (bulkMode) {
                    toggleSelect(asset.id);
                  } else {
                    setLightboxAsset(asset);
                  }
                }}
                className={cn(
                  'group relative overflow-hidden rounded-2xl border bg-[#0e121b] transition-all cursor-pointer',
                  isSelected
                    ? 'border-violet-500 ring-2 ring-violet-500/30'
                    : 'border-slate-800/90 hover:border-violet-500/50',
                )}
              >
                <div className="relative aspect-square overflow-hidden bg-[#07090f]">
                  {asset.mediaType === 'video' ? (
                    <video
                      src={asset.url}
                      muted
                      loop
                      onMouseEnter={(e) => void e.currentTarget.play()}
                      onMouseLeave={(e) => e.currentTarget.pause()}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <img
                      src={asset.url}
                      alt={asset.title}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  )}

                  {/* Top badges */}
                  <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5">
                    {bulkMode && (
                      <span className="rounded-md bg-black/75 p-1 text-white">
                        {isSelected ? (
                          <CheckSquare className="h-4 w-4 text-violet-400" />
                        ) : (
                          <Square className="h-4 w-4 text-slate-400" />
                        )}
                      </span>
                    )}
                    {asset.mediaType === 'video' && (
                      <Badge tone="blue" className="bg-black/75 backdrop-blur-sm">
                        <Film className="h-3 w-3" /> Video
                      </Badge>
                    )}
                  </div>

                  {/* Favorite icon */}
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      await api.updateAsset(asset.id, { isFavorite: !asset.isFavorite });
                      await loadGallery();
                    }}
                    className="absolute right-2.5 top-2.5 rounded-full bg-black/65 p-1.5 text-slate-200 opacity-90 transition-all hover:bg-black hover:scale-105 cursor-pointer"
                  >
                    <Heart
                      className={`h-3.5 w-3.5 ${
                        asset.isFavorite ? 'fill-rose-500 text-rose-500' : ''
                      }`}
                    />
                  </button>
                </div>

                <div className="p-3">
                  <p className="truncate text-xs font-semibold text-slate-100">{asset.title}</p>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                    <span className="truncate">{asset.job?.modelDisplayName || 'Studio Asset'}</span>
                    <span className="shrink-0 font-mono">{formatBytes(asset.fileSizeBytes)}</span>
                  </div>
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    {formatRelativeTime(asset.createdAt)}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* New Collection Modal */}
      <Modal
        open={newCollectionOpen}
        onClose={() => setNewCollectionOpen(false)}
        title="Create Gallery Collection"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreateCollection} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Collection Name *</label>
            <Input
              value={collectionName}
              onChange={(e) => setCollectionName(e.target.value)}
              placeholder="e.g. Autumn Lookbook"
              required
              autoFocus
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Description</label>
            <Textarea
              rows={2}
              value={collectionDesc}
              onChange={(e) => setCollectionDesc(e.target.value)}
              placeholder="Optional notes..."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setNewCollectionOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Create Collection
            </Button>
          </div>
        </form>
      </Modal>

      <MediaLightbox
        asset={lightboxAsset}
        collections={collections}
        onClose={() => setLightboxAsset(null)}
        onUpdated={() => {
          void loadGallery();
          void onRefreshCollections();
        }}
        onReuseSettings={onReuseSettings}
        onReuseAsInput={onReuseAsInput}
        onToast={onToast}
      />
    </div>
  );
}
