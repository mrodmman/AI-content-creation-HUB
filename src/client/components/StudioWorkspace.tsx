import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Copy,
  Download,
  Film,
  Heart,
  Image as ImageIcon,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  Send,
  Sparkles,
  Star,
  StopCircle,
  UserCheck,
  Wand2,
} from 'lucide-react';
import { parseModelInputSchema } from '../../shared/schemaParser';
import type {
  CharacterProfile,
  Collection,
  GenerationJob,
  MediaAsset,
  ModelCategory,
  ModelPreset,
  SavedPrompt,
  StudioModel,
  StudioType,
} from '../../shared/types';
import { api, ApiError } from '../lib/api';
import { cn, formatCurrency, formatRelativeTime, triggerAssetDownload } from '../lib/utils';
import { DynamicSchemaForm } from './DynamicSchemaForm';
import { MediaLightbox } from './MediaLightbox';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  JobStatusBadge,
  Modal,
  Select,
  Switch,
  TelegramStatusBadge,
} from './ui/primitives';

export interface StudioHandoffPayload {
  targetStudio: StudioType;
  modelId?: string | null;
  params?: Record<string, unknown>;
  inputAsset?: MediaAsset;
  characterProfileId?: string | null;
  nonce: number;
}

interface StudioWorkspaceProps {
  studioType: 'image' | 'video' | 'edit';
  title: string;
  subtitle: string;
  allowedCategories: ModelCategory[];
  models: StudioModel[];
  prompts: SavedPrompt[];
  characters: CharacterProfile[];
  collections: Collection[];
  galleryAssets: MediaAsset[];
  handoff: StudioHandoffPayload | null;
  onConsumeHandoff: () => void;
  onNavigate: (page: string) => void;
  onReuseInStudio: (handoff: Omit<StudioHandoffPayload, 'nonce'>) => void;
  onDataChanged: () => void;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export function StudioWorkspace({
  studioType,
  title,
  subtitle,
  allowedCategories,
  models,
  prompts,
  characters,
  collections,
  galleryAssets,
  handoff,
  onConsumeHandoff,
  onNavigate,
  onReuseInStudio,
  onDataChanged,
  onToast,
}: StudioWorkspaceProps) {
  const compatibleModels = useMemo(
    () =>
      models.filter(
        (m) => m.isEnabled && allowedCategories.includes(m.category),
      ),
    [models, allowedCategories],
  );

  const favoriteModels = useMemo(
    () => compatibleModels.filter((m) => m.isFavorite),
    [compatibleModels],
  );

  const [selectedModelId, setSelectedModelId] = useState<string>('');
  const [formValues, setFormValues] = useState<Record<string, unknown>>({});
  const [sendToTelegram, setSendToTelegram] = useState(true);
  const [selectedCharacterId, setSelectedCharacterId] = useState<string>('');
  const [presets, setPresets] = useState<ModelPreset[]>([]);
  const [savePresetOpen, setSavePresetOpen] = useState(false);
  const [presetName, setPresetName] = useState('');

  const [recentJobs, setRecentJobs] = useState<GenerationJob[]>([]);
  const [activeJob, setActiveJob] = useState<GenerationJob | null>(null);
  const [selectedPreviewAsset, setSelectedPreviewAsset] = useState<MediaAsset | null>(null);
  const [lightboxAsset, setLightboxAsset] = useState<MediaAsset | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [sendingTelegramJobId, setSendingTelegramJobId] = useState<string | null>(null);
  const [confirmExpensiveMessage, setConfirmExpensiveMessage] = useState<string | null>(null);
  const [pendingRequestId, setPendingRequestId] = useState<string | null>(null);

  const selectedModel = useMemo(
    () => compatibleModels.find((m) => m.id === selectedModelId) ?? compatibleModels[0] ?? null,
    [compatibleModels, selectedModelId],
  );

  const parsedSchema = useMemo(
    () => (selectedModel ? parseModelInputSchema(selectedModel.inputSchema) : null),
    [selectedModel],
  );

  // Pick initial model
  useEffect(() => {
    if (!selectedModelId && compatibleModels.length > 0) {
      const first = favoriteModels[0] ?? compatibleModels[0];
      setSelectedModelId(first.id);
      setFormValues({ ...first.defaultParams, ...first.lastUsedParams });
    }
  }, [compatibleModels, favoriteModels, selectedModelId]);

  // Load model presets when model changes
  useEffect(() => {
    if (!selectedModel) return;
    api
      .listModelPresets(selectedModel.id)
      .then((res) => setPresets(res.presets))
      .catch(() => setPresets([]));
  }, [selectedModel?.id]);

  // Load recent jobs for this studio
  const loadRecentJobs = async () => {
    try {
      const res = await api.listGenerations({ studioType, limit: 16 });
      setRecentJobs(res.jobs);
      if (!activeJob && res.jobs.length > 0) {
        setActiveJob(res.jobs[0]);
        if (res.jobs[0].assets.length > 0) {
          setSelectedPreviewAsset(res.jobs[0].assets[0]);
        }
      }
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    void loadRecentJobs();
  }, [studioType]);

  // Apply cross-page studio handoff (from Gallery Reuse, Prompt Library, Character Profile, etc.)
  useEffect(() => {
    if (!handoff || handoff.targetStudio !== studioType) return;

    const targetModel =
      (handoff.modelId ? compatibleModels.find((m) => m.id === handoff.modelId) : null) ??
      selectedModel ??
      compatibleModels[0] ??
      null;

    if (targetModel) {
      setSelectedModelId(targetModel.id);
      const schema = parseModelInputSchema(targetModel.inputSchema);
      const nextParams: Record<string, unknown> = {
        ...targetModel.defaultParams,
        ...targetModel.lastUsedParams,
        ...(handoff.params ?? {}),
      };

      if (handoff.inputAsset) {
        const firstFileField = schema.fileFieldKeys[0] || 'image';
        const fieldDef = schema.fields.find((f) => f.key === firstFileField);
        const refVal = `asset://${handoff.inputAsset.id}`;
        nextParams[firstFileField] =
          fieldDef?.control === 'file-array' ? [refVal] : refVal;
      }

      setFormValues(nextParams);
    }

    if (handoff.characterProfileId !== undefined) {
      setSelectedCharacterId(handoff.characterProfileId || '');
    }

    onConsumeHandoff();
  }, [handoff, studioType, compatibleModels]);

  // Poll active non-terminal job asynchronously
  useEffect(() => {
    if (!activeJob) return;
    const isRunning =
      activeJob.status === 'pending' ||
      activeJob.status === 'starting' ||
      activeJob.status === 'processing';
    if (!isRunning) return;

    const timer = window.setInterval(async () => {
      try {
        const { job } = await api.pollGeneration(activeJob.id);
        setActiveJob(job);
        setRecentJobs((prev) => prev.map((item) => (item.id === job.id ? job : item)));
        if (job.status === 'succeeded') {
          if (job.assets.length > 0) {
            setSelectedPreviewAsset(job.assets[0]);
          }
          onDataChanged();
          onToast('Generation completed and saved to private R2 storage.', 'success');
        } else if (job.status === 'failed') {
          onToast(job.errorMessage || 'Generation failed.', 'error');
        }
      } catch {
        // Keep polling gracefully on transient error
      }
    }, 2000);

    return () => window.clearInterval(timer);
  }, [activeJob?.id, activeJob?.status]);

  const handleSelectModel = (modelId: string) => {
    const next = compatibleModels.find((m) => m.id === modelId);
    if (!next) return;
    const existingPrompt = typeof formValues.prompt === 'string' ? formValues.prompt : '';
    setSelectedModelId(next.id);
    setFormValues({
      ...next.defaultParams,
      ...next.lastUsedParams,
      ...(existingPrompt ? { prompt: existingPrompt } : {}),
    });
  };

  const handleApplySavedPrompt = (promptId: string) => {
    const p = prompts.find((item) => item.id === promptId);
    if (!p) return;
    const nextValues: Record<string, unknown> = {
      ...formValues,
      ...p.savedParams,
      prompt: p.promptText,
    };
    if (p.negativePrompt) {
      nextValues.negative_prompt = p.negativePrompt;
    }
    setFormValues(nextValues);
    if (p.characterProfileId) {
      setSelectedCharacterId(p.characterProfileId);
    }
    onToast(`Loaded prompt "${p.name}".`, 'info');
  };

  const handleApplyCharacter = (charId: string) => {
    setSelectedCharacterId(charId);
    const char = characters.find((c) => c.id === charId);
    if (!char) return;

    const nextValues: Record<string, unknown> = {
      ...formValues,
      ...char.defaultParams,
    };

    if (char.triggerWord) {
      const currentPrompt = typeof nextValues.prompt === 'string' ? nextValues.prompt : '';
      if (!currentPrompt.includes(char.triggerWord)) {
        nextValues.prompt = currentPrompt
          ? `${char.triggerWord}, ${currentPrompt}`
          : `${char.triggerWord}, `;
      }
    }

    // Attach first character reference image if model supports file inputs
    if (char.references.length > 0 && parsedSchema && parsedSchema.fileFieldKeys.length > 0) {
      const targetKey = parsedSchema.fileFieldKeys[0];
      const fieldDef = parsedSchema.fields.find((f) => f.key === targetKey);
      const refVal = `asset://${char.references[0].mediaAssetId}`;
      nextValues[targetKey] = fieldDef?.control === 'file-array' ? [refVal] : refVal;
    }

    setFormValues(nextValues);
    onToast(`Applied character profile "${char.name}".`, 'info');
  };

  const estimatedRunCost = useMemo(() => {
    if (!selectedModel || selectedModel.estimatedCostUsd === null) return null;
    const countKey = parsedSchema?.outputCountKey;
    const qty =
      countKey && typeof formValues[countKey] === 'number'
        ? Math.max(1, Math.trunc(formValues[countKey] as number))
        : 1;
    return selectedModel.estimatedCostUsd * qty;
  }, [selectedModel, parsedSchema, formValues]);

  const executeGeneration = async (confirmedExpensive = false, reuseRequestId?: string) => {
    if (!selectedModel) return;
    const requestId = reuseRequestId || crypto.randomUUID();
    setPendingRequestId(requestId);
    setSubmitting(true);
    setConfirmExpensiveMessage(null);

    try {
      const res = await api.submitGeneration({
        modelId: selectedModel.id,
        studioType,
        inputParams: formValues,
        sendToTelegram,
        characterProfileId: selectedCharacterId || null,
        clientRequestId: requestId,
        confirmedExpensive,
      });

      setActiveJob(res.job);
      setRecentJobs((prev) => [res.job, ...prev.filter((j) => j.id !== res.job.id)]);
      if (res.job.assets.length > 0) {
        setSelectedPreviewAsset(res.job.assets[0]);
      }
      onToast(
        res.job.isMock
          ? 'Demo generation queued — processing sample output...'
          : 'Generation submitted to Replicate.',
        'info',
      );
      onDataChanged();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CONFIRM_EXPENSIVE') {
        setConfirmExpensiveMessage(err.message);
      } else {
        onToast(err instanceof Error ? err.message : 'Failed to start generation.', 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelActiveJob = async () => {
    if (!activeJob) return;
    try {
      const { job } = await api.cancelGeneration(activeJob.id);
      setActiveJob(job);
      setRecentJobs((prev) => prev.map((j) => (j.id === job.id ? job : j)));
      onToast('Generation canceled.', 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to cancel job.', 'error');
    }
  };

  const handleSendToTelegram = async (job: GenerationJob, assetId?: string) => {
    setSendingTelegramJobId(job.id);
    try {
      const res = await api.sendGenerationToTelegram(job.id, assetId);
      setActiveJob(res.job);
      setRecentJobs((prev) => prev.map((j) => (j.id === res.job.id ? res.job : j)));
      if (res.ok) {
        onToast('Media delivered to Telegram.', 'success');
      } else {
        onToast(res.error || 'Telegram delivery failed.', 'error');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Telegram delivery failed.', 'error');
    } finally {
      setSendingTelegramJobId(null);
    }
  };

  const handleSavePreset = async () => {
    if (!selectedModel || !presetName.trim()) return;
    try {
      const { preset } = await api.createModelPreset(selectedModel.id, {
        name: presetName.trim(),
        params: formValues,
      });
      setPresets((prev) => [preset, ...prev]);
      setPresetName('');
      setSavePresetOpen(false);
      onToast(`Saved preset "${preset.name}".`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save preset.', 'error');
    }
  };

  const handleDuplicateJobSettings = (job: GenerationJob) => {
    if (job.modelId && compatibleModels.some((m) => m.id === job.modelId)) {
      setSelectedModelId(job.modelId);
    }
    setFormValues({ ...job.inputParams });
    onToast('Loaded previous generation settings into editor.', 'info');
  };

  const activePreviewAsset =
    selectedPreviewAsset && activeJob?.assets.some((a) => a.id === selectedPreviewAsset.id)
      ? selectedPreviewAsset
      : activeJob?.assets[0] ?? null;

  const isRunning =
    activeJob?.status === 'pending' ||
    activeJob?.status === 'starting' ||
    activeJob?.status === 'processing';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">{title}</h1>
          <p className="mt-1 text-sm text-slate-400">{subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => onNavigate('models')}>
            <Layers className="h-3.5 w-3.5 text-violet-400" />
            Manage Models
          </Button>
          <Button variant="outline" size="sm" onClick={() => onNavigate('gallery')}>
            <ImageIcon className="h-3.5 w-3.5 text-blue-400" />
            Open Gallery
          </Button>
        </div>
      </div>

      {compatibleModels.length === 0 ? (
        <EmptyState
          icon={
            studioType === 'video' ? (
              <Film className="h-6 w-6" />
            ) : studioType === 'edit' ? (
              <Wand2 className="h-6 w-6" />
            ) : (
              <Sparkles className="h-6 w-6" />
            )
          }
          title={`No enabled models for ${title}`}
          description="Import a compatible Replicate model in Model Manager to unlock dynamic schema forms here."
          action={
            <Button variant="primary" onClick={() => onNavigate('models')}>
              Import Replicate Model
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[440px_1fr]">
          {/* Left Panel: Model & Dynamic Generation Settings */}
          <Card className="flex flex-col overflow-hidden">
            <div className="space-y-4 border-b border-slate-800/80 p-5">
              {/* Favorite Models Quick Pills */}
              {favoriteModels.length > 0 && (
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Favorite Models
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {favoriteModels.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleSelectModel(m.id)}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-all cursor-pointer',
                          selectedModel?.id === m.id
                            ? 'border-violet-500/70 bg-violet-500/15 text-violet-200'
                            : 'border-slate-800 bg-[#0d111a] text-slate-300 hover:border-slate-700 hover:text-white',
                        )}
                      >
                        <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                        {m.displayName}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Model Dropdown */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-300">Active Model</label>
                  {selectedModel?.isMock && <Badge tone="amber">Demo Model</Badge>}
                </div>
                <Select
                  value={selectedModel?.id || ''}
                  onChange={(e) => handleSelectModel(e.target.value)}
                >
                  {compatibleModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayName} ({m.identifier})
                    </option>
                  ))}
                </Select>
                {selectedModel?.description && (
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    {selectedModel.description}
                  </p>
                )}
              </div>

              {/* Saved Prompt, Character Profile, & Model Presets Strip */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    Saved Prompt
                  </label>
                  <Select
                    value=""
                    onChange={(e) => handleApplySavedPrompt(e.target.value)}
                    className="h-8.5 text-xs"
                  >
                    <option value="">Load saved prompt...</option>
                    {prompts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.category})
                      </option>
                    ))}
                  </Select>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    Character Profile
                  </label>
                  <Select
                    value={selectedCharacterId}
                    onChange={(e) => handleApplyCharacter(e.target.value)}
                    className="h-8.5 text-xs"
                  >
                    <option value="">No character preset</option>
                    {characters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.triggerWord ? `(${c.triggerWord})` : ''}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              {/* Model Presets */}
              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="flex flex-1 items-center gap-2">
                  {presets.length > 0 ? (
                    <Select
                      value=""
                      onChange={(e) => {
                        const preset = presets.find((p) => p.id === e.target.value);
                        if (preset) {
                          setFormValues((prev) => ({ ...prev, ...preset.params }));
                          onToast(`Applied preset "${preset.name}".`, 'info');
                        }
                      }}
                      className="h-8 text-xs"
                    >
                      <option value="">Load model preset ({presets.length})...</option>
                      {presets.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <span className="text-[11px] text-slate-500">
                      Settings are saved automatically per model
                    </span>
                  )}
                </div>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => setSavePresetOpen(true)}
                >
                  <BookmarkPlus className="h-3.5 w-3.5 text-violet-400" />
                  Save Preset
                </Button>
              </div>
            </div>

            {/* Dynamic Schema Form */}
            <div className="max-h-[56vh] flex-1 overflow-y-auto p-5 xl:max-h-[calc(100vh-370px)]">
              {selectedModel && (
                <DynamicSchemaForm
                  inputSchema={selectedModel.inputSchema}
                  values={formValues}
                  onChange={setFormValues}
                  galleryAssets={galleryAssets}
                  onToast={onToast}
                />
              )}
            </div>

            {/* Sticky Submit Footer */}
            <div className="space-y-3 border-t border-slate-800/90 bg-[#0d1018]/90 p-5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Switch
                    id={`telegram-toggle-${studioType}`}
                    checked={sendToTelegram}
                    onCheckedChange={setSendToTelegram}
                  />
                  <label
                    htmlFor={`telegram-toggle-${studioType}`}
                    className="text-xs font-medium text-slate-300 cursor-pointer"
                  >
                    Auto-send to Telegram
                  </label>
                </div>

                <div className="text-right">
                  <span className="block text-[10px] uppercase tracking-wider text-slate-500">
                    Est. Cost
                  </span>
                  <span className="font-mono text-xs font-semibold text-violet-300">
                    {estimatedRunCost !== null ? formatCurrency(estimatedRunCost) : 'Not listed'}
                  </span>
                </div>
              </div>

              <Button
                type="button"
                variant="primary"
                size="lg"
                className="w-full"
                loading={submitting}
                onClick={() => void executeGeneration(false)}
              >
                {studioType === 'video' ? (
                  <Play className="h-4 w-4" />
                ) : studioType === 'edit' ? (
                  <Wand2 className="h-4 w-4" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                {studioType === 'video'
                  ? 'Generate Video'
                  : studioType === 'edit'
                    ? 'Run Image Edit'
                    : 'Generate Image'}
              </Button>
            </div>
          </Card>

          {/* Right Panel: Large Output Preview Stage & Recent Studio History */}
          <div className="flex flex-col gap-6">
            <Card className="overflow-hidden">
              {/* Active Job Status Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  {activeJob ? (
                    <>
                      <JobStatusBadge status={activeJob.status} />
                      <span className="text-sm font-semibold text-white">
                        {activeJob.modelDisplayName}
                      </span>
                      {activeJob.isMock && <Badge tone="amber">Demo Output</Badge>}
                      {activeJob.telegramDeliveries[0] && (
                        <TelegramStatusBadge status={activeJob.telegramDeliveries[0].status} />
                      )}
                    </>
                  ) : (
                    <span className="text-sm font-medium text-slate-400">
                      Output Preview Stage
                    </span>
                  )}
                </div>

                {activeJob && (
                  <div className="flex items-center gap-2">
                    {isRunning && (
                      <>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={async () => {
                            const { job } = await api.pollGeneration(activeJob.id);
                            setActiveJob(job);
                          }}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Refresh
                        </Button>
                        <Button size="xs" variant="danger" onClick={() => void handleCancelActiveJob()}>
                          <StopCircle className="h-3.5 w-3.5" />
                          Cancel
                        </Button>
                      </>
                    )}
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => handleDuplicateJobSettings(activeJob)}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Duplicate Settings
                    </Button>
                  </div>
                )}
              </div>

              {/* Main Stage */}
              <div className="p-5">
                {isRunning ? (
                  <div className="flex min-h-[380px] flex-col items-center justify-center rounded-2xl border border-violet-500/20 bg-[#080a10] p-8 text-center">
                    <div className="relative mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-600/25 to-blue-600/25 ring-1 ring-violet-500/40">
                      <Loader2 className="h-8 w-8 animate-spin text-violet-400" />
                    </div>
                    <h3 className="text-lg font-semibold text-white">
                      {activeJob?.status === 'processing'
                        ? 'Synthesizing media on worker...'
                        : 'Starting prediction...'}
                    </h3>
                    <p className="mt-1.5 max-w-md text-xs text-slate-400">
                      Runs asynchronously on Replicate. You can safely close the browser — completed
                      media will be saved to private R2 and delivered to Telegram automatically.
                    </p>
                    {activeJob?.providerPredictionId && (
                      <p className="mt-4 font-mono text-[11px] text-slate-500">
                        Prediction ID: {activeJob.providerPredictionId}
                      </p>
                    )}
                  </div>
                ) : activeJob?.status === 'failed' ? (
                  <div className="flex min-h-[320px] flex-col items-center justify-center rounded-2xl border border-rose-500/30 bg-rose-950/10 p-8 text-center">
                    <AlertTriangle className="mb-3 h-10 w-10 text-rose-400" />
                    <h3 className="text-base font-semibold text-rose-200">Generation Failed</h3>
                    <p className="mt-2 max-w-lg text-sm text-rose-300/90">
                      {activeJob.errorMessage || 'Provider returned an error.'}
                    </p>
                  </div>
                ) : activePreviewAsset ? (
                  <div className="space-y-4">
                    <div className="group relative flex min-h-[380px] items-center justify-center overflow-hidden rounded-2xl border border-slate-800/90 bg-[#07090f]">
                      {activePreviewAsset.mediaType === 'video' ? (
                        <video
                          src={activePreviewAsset.url}
                          controls
                          autoPlay
                          loop
                          className="max-h-[540px] w-full object-contain"
                        />
                      ) : (
                        <img
                          src={activePreviewAsset.url}
                          alt={activePreviewAsset.title}
                          onClick={() => setLightboxAsset(activePreviewAsset)}
                          className="max-h-[540px] w-full cursor-zoom-in object-contain"
                        />
                      )}
                    </div>

                    {/* Multi-output thumbnail strip */}
                    {activeJob && activeJob.assets.length > 1 && (
                      <div className="flex gap-2.5 overflow-x-auto pb-1">
                        {activeJob.assets.map((asset, idx) => (
                          <button
                            key={asset.id}
                            type="button"
                            onClick={() => setSelectedPreviewAsset(asset)}
                            className={cn(
                              'relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border-2 transition-all cursor-pointer',
                              activePreviewAsset.id === asset.id
                                ? 'border-violet-500 ring-2 ring-violet-500/30'
                                : 'border-slate-800 opacity-70 hover:opacity-100',
                            )}
                          >
                            <img
                              src={asset.url}
                              alt={`Output ${idx + 1}`}
                              className="h-full w-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Preview Action Toolbar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-[#0c0f17] p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() =>
                            triggerAssetDownload(
                              activePreviewAsset.id,
                              activePreviewAsset.originalFilename,
                            )
                          }
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download
                        </Button>
                        {activeJob && (
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={sendingTelegramJobId === activeJob.id}
                            onClick={() =>
                              void handleSendToTelegram(activeJob, activePreviewAsset.id)
                            }
                          >
                            <Send className="h-3.5 w-3.5 text-blue-400" />
                            Send to Telegram
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            await api.updateAsset(activePreviewAsset.id, {
                              isFavorite: !activePreviewAsset.isFavorite,
                            });
                            await loadRecentJobs();
                            onDataChanged();
                          }}
                        >
                          <Heart
                            className={cn(
                              'h-3.5 w-3.5',
                              activePreviewAsset.isFavorite && 'fill-rose-500 text-rose-500',
                            )}
                          />
                          {activePreviewAsset.isFavorite ? 'Favorited' : 'Favorite'}
                        </Button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {activePreviewAsset.mediaType === 'image' && (
                          <>
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() =>
                                onReuseInStudio({
                                  targetStudio: 'video',
                                  inputAsset: activePreviewAsset,
                                })
                              }
                            >
                              <Film className="h-3.5 w-3.5 text-blue-400" />
                              Send to Video Studio
                            </Button>
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() =>
                                onReuseInStudio({
                                  targetStudio: 'edit',
                                  inputAsset: activePreviewAsset,
                                })
                              }
                            >
                              <Wand2 className="h-3.5 w-3.5 text-violet-400" />
                              Edit / Upscale
                            </Button>
                          </>
                        )}
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() => setLightboxAsset(activePreviewAsset)}
                        >
                          Inspect / Organize
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex min-h-[380px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-800 bg-[#080a10]/80 p-8 text-center">
                    <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500/15 to-blue-500/15 text-violet-300 ring-1 ring-violet-500/25">
                      {studioType === 'video' ? (
                        <Film className="h-6 w-6" />
                      ) : studioType === 'edit' ? (
                        <Wand2 className="h-6 w-6" />
                      ) : (
                        <Sparkles className="h-6 w-6" />
                      )}
                    </div>
                    <h3 className="text-base font-semibold text-white">Ready to Create</h3>
                    <p className="mt-1.5 max-w-md text-sm text-slate-400">
                      Configure your model parameters on the left and press Generate. Completed
                      outputs are automatically stored in private Cloudflare R2 and can be routed
                      straight to your Telegram bot.
                    </p>
                  </div>
                )}
              </div>
            </Card>

            {/* Recent Studio History Strip */}
            <Card className="p-5">
              <div className="mb-3.5 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">Recent {title} History</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('history')}
                  className="text-xs font-medium text-violet-400 hover:text-violet-300 cursor-pointer"
                >
                  View full history →
                </button>
              </div>
              {recentJobs.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  No runs in this studio yet.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                  {recentJobs.slice(0, 8).map((job) => {
                    const thumb = job.assets[0];
                    return (
                      <button
                        key={job.id}
                        type="button"
                        onClick={() => {
                          setActiveJob(job);
                          setSelectedPreviewAsset(thumb ?? null);
                        }}
                        className={cn(
                          'group relative overflow-hidden rounded-xl border text-left transition-all cursor-pointer',
                          activeJob?.id === job.id
                            ? 'border-violet-500/75 ring-2 ring-violet-500/20'
                            : 'border-slate-800 hover:border-slate-700',
                        )}
                      >
                        <div className="aspect-square w-full bg-[#0a0d14]">
                          {thumb ? (
                            thumb.mediaType === 'video' ? (
                              <video
                                src={thumb.url}
                                muted
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <img
                                src={thumb.url}
                                alt={thumb.title}
                                className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                              />
                            )
                          ) : (
                            <div className="flex h-full items-center justify-center p-3">
                              <JobStatusBadge status={job.status} />
                            </div>
                          )}
                        </div>
                        <div className="bg-[#0e121b] p-2">
                          <p className="truncate text-[11px] font-medium text-slate-200">
                            {job.prompt || job.modelDisplayName}
                          </p>
                          <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
                            <span>{formatRelativeTime(job.createdAt)}</span>
                            {job.telegramDeliveries[0]?.status === 'sent' && (
                              <span className="text-emerald-400">TG ✓</span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* Save Preset Modal */}
      <Modal
        open={savePresetOpen}
        onClose={() => setSavePresetOpen(false)}
        title="Save Model Parameter Preset"
        subtitle={`Reusable configuration for ${selectedModel?.displayName || 'selected model'}`}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Preset Name</label>
            <Input
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder="e.g. Moody 4:5 Editorial Portrait"
              autoFocus
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setSavePresetOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" disabled={!presetName.trim()} onClick={() => void handleSavePreset()}>
              Save Preset
            </Button>
          </div>
        </div>
      </Modal>

      {/* Expensive Job Confirmation Modal */}
      <Modal
        open={Boolean(confirmExpensiveMessage)}
        onClose={() => setConfirmExpensiveMessage(null)}
        title="Confirm High-Cost Generation"
        subtitle="Budget protection requires explicit confirmation"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            <p className="text-sm text-amber-100">{confirmExpensiveMessage}</p>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmExpensiveMessage(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => void executeGeneration(true, pendingRequestId || undefined)}
            >
              Confirm &amp; Generate
            </Button>
          </div>
        </div>
      </Modal>

      {/* Lightbox */}
      <MediaLightbox
        asset={lightboxAsset}
        collections={collections}
        onClose={() => setLightboxAsset(null)}
        onUpdated={() => {
          void loadRecentJobs();
          onDataChanged();
        }}
        onReuseSettings={(asset) => {
          if (asset.job) {
            onReuseInStudio({
              targetStudio: asset.job.studioType,
              modelId: asset.job.modelId,
              params: asset.job.inputParams,
            });
          }
        }}
        onReuseAsInput={(asset, target) =>
          onReuseInStudio({ targetStudio: target, inputAsset: asset })
        }
        onToast={onToast}
      />
    </div>
  );
}

export { UserCheck };
