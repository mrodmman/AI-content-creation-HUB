import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  BookMarked,
  Clock,
  Film,
  Images,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Sparkles,
  UserCheck,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AuthStatus,
  CharacterProfile,
  Collection,
  GenerationJob,
  MediaAsset,
  SavedPrompt,
  StudioModel,
  StudioType,
  SystemStatus,
  UsageSummary,
} from '../shared/types';
import { LoginScreen } from './components/LoginScreen';
import {
  StudioWorkspace,
  type StudioHandoffPayload,
} from './components/StudioWorkspace';
import { Badge } from './components/ui/primitives';
import { api } from './lib/api';
import { cn } from './lib/utils';
import { CharacterProfilesPage } from './pages/CharacterProfilesPage';
import { DashboardPage } from './pages/DashboardPage';
import { GalleryPage } from './pages/GalleryPage';
import { GenerationHistoryPage } from './pages/GenerationHistoryPage';
import { ModelManagerPage } from './pages/ModelManagerPage';
import { PromptLibraryPage } from './pages/PromptLibraryPage';
import { SettingsPage } from './pages/SettingsPage';
import { UsageCostsPage } from './pages/UsageCostsPage';

type PageId =
  | 'dashboard'
  | 'image-studio'
  | 'video-studio'
  | 'image-editing'
  | 'gallery'
  | 'models'
  | 'characters'
  | 'prompts'
  | 'history'
  | 'usage'
  | 'settings';

interface ToastItem {
  id: string;
  message: string;
  tone: 'success' | 'error' | 'info';
}

const NAV_GROUPS: Array<{
  label: string;
  items: Array<{ id: PageId; label: string; icon: React.ComponentType<{ className?: string }> }>;
}> = [
  {
    label: 'Create',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'image-studio', label: 'Image Studio', icon: Sparkles },
      { id: 'video-studio', label: 'Video Studio', icon: Film },
      { id: 'image-editing', label: 'Image Editing', icon: Wand2 },
    ],
  },
  {
    label: 'Library & Models',
    items: [
      { id: 'gallery', label: 'Gallery', icon: Images },
      { id: 'models', label: 'Model Manager', icon: Layers },
      { id: 'characters', label: 'Character Profiles', icon: UserCheck },
      { id: 'prompts', label: 'Prompt Library', icon: BookMarked },
    ],
  },
  {
    label: 'Operations',
    items: [
      { id: 'history', label: 'Generation History', icon: Clock },
      { id: 'usage', label: 'Usage & Costs', icon: BarChart3 },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

function studioTypeToPage(studio: StudioType): PageId {
  if (studio === 'video') return 'video-studio';
  if (studio === 'edit' || studio === 'upscale') return 'image-editing';
  return 'image-studio';
}

function modelCategoryToStudio(category: StudioModel['category']): StudioType {
  if (category === 'text-to-video' || category === 'image-to-video') return 'video';
  if (category === 'image-editing' || category === 'image-to-image' || category === 'upscaling')
    return 'edit';
  return 'image';
}

export function App() {
  const [page, setPage] = useState<PageId>(() => {
    const param = new URLSearchParams(window.location.search).get('page');
    const valid: PageId[] = [
      'dashboard',
      'image-studio',
      'video-studio',
      'image-editing',
      'gallery',
      'models',
      'characters',
      'prompts',
      'history',
      'usage',
      'settings',
    ];
    return param && valid.includes(param as PageId) ? (param as PageId) : 'dashboard';
  });

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [models, setModels] = useState<StudioModel[]>([]);
  const [prompts, setPrompts] = useState<SavedPrompt[]>([]);
  const [characters, setCharacters] = useState<CharacterProfile[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [recentJobs, setRecentJobs] = useState<GenerationJob[]>([]);
  const [galleryAssets, setGalleryAssets] = useState<MediaAsset[]>([]);
  const [usage, setUsage] = useState<UsageSummary | null>(null);

  const [handoff, setHandoff] = useState<StudioHandoffPayload | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'info') => {
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const refreshSystem = useCallback(async () => {
    try {
      const status = await api.getSystemStatus();
      setSystemStatus(status);
    } catch {
      // ignore
    }
  }, []);

  const refreshModels = useCallback(async () => {
    const res = await api.listModels();
    setModels(res.models);
  }, []);

  const refreshPrompts = useCallback(async () => {
    const res = await api.listPrompts();
    setPrompts(res.prompts);
  }, []);

  const refreshCharacters = useCallback(async () => {
    const res = await api.listCharacters();
    setCharacters(res.characters);
  }, []);

  const refreshCollections = useCallback(async () => {
    const res = await api.listCollections();
    setCollections(res.collections);
  }, []);

  const refreshActivityAndUsage = useCallback(async () => {
    const [jobsRes, galleryRes, usageRes] = await Promise.all([
      api.listGenerations({ limit: 12 }),
      api.listGallery({ limit: 40 }),
      api.getUsage(),
    ]);
    setRecentJobs(jobsRes.jobs);
    setGalleryAssets(galleryRes.assets);
    setUsage(usageRes.usage);
  }, []);

  const bootstrap = useCallback(async () => {
    try {
      const status = await api.getAuthStatus();
      setAuthStatus(status);
      setAuthChecked(true);
      if (!status.authenticated) {
        return;
      }

      await refreshSystem();
      await Promise.all([
        refreshModels(),
        refreshPrompts(),
        refreshCharacters(),
        refreshCollections(),
        refreshActivityAndUsage(),
      ]);
    } catch (err) {
      setAuthChecked(true);
      pushToast(
        err instanceof Error ? err.message : 'Unable to reach Kraken Studio API.',
        'error',
      );
    }
  }, [
    refreshSystem,
    refreshModels,
    refreshPrompts,
    refreshCharacters,
    refreshCollections,
    refreshActivityAndUsage,
    pushToast,
  ]);

  const handleLogout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setSystemStatus(null);
    setAuthStatus((prev) =>
      prev
        ? { ...prev, authenticated: false, authMode: null }
        : { authenticated: false, authMode: null, passwordConfigured: true, accessConfigured: false },
    );
  }, []);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const navigate = (nextPage: string) => {
    setPage(nextPage as PageId);
    setMobileNavOpen(false);
    const url = new URL(window.location.href);
    url.searchParams.set('page', nextPage);
    window.history.replaceState({}, '', url.toString());
  };

  const triggerStudioHandoff = (payload: Omit<StudioHandoffPayload, 'nonce'>) => {
    setHandoff({ ...payload, nonce: Date.now() });
    navigate(studioTypeToPage(payload.targetStudio));
  };

  const renderNavContent = () => (
    <div className="flex h-full flex-col">
      {/* Brand */}
      <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-4">
        <button
          type="button"
          onClick={() => navigate('dashboard')}
          className="flex items-center gap-3 text-left cursor-pointer"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-blue-500 text-white shadow-lg shadow-violet-900/40">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <p className="font-display text-sm font-bold tracking-tight text-white">
              Kraken Studio
            </p>
            <p className="text-[10px] font-medium uppercase tracking-widest text-slate-400">
              AI Media Hub
            </p>
          </div>
        </button>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 lg:hidden cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation Sections */}
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="space-y-1">
            <p className="px-3 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
              {group.label}
            </p>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = page === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-all cursor-pointer',
                    active
                      ? 'bg-gradient-to-r from-violet-600/20 to-blue-500/15 text-white ring-1 ring-violet-500/35'
                      : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100',
                  )}
                >
                  <Icon
                    className={cn(
                      'h-4 w-4 shrink-0',
                      active ? 'text-violet-400' : 'text-slate-500',
                    )}
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Bottom Status Footer */}
      <div className="border-t border-slate-800/80 p-3.5">
        <div className="rounded-xl border border-slate-800 bg-[#0b0e16] p-3 text-[11px]">
          <div className="flex items-center justify-between">
            <span className="font-medium text-slate-300">Mode</span>
            {systemStatus?.mockModeActive ? (
              <Badge tone="amber">Demo Mode</Badge>
            ) : (
              <Badge tone="emerald">Live API</Badge>
            )}
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <p className="truncate font-mono text-[10px] text-slate-500">
              {systemStatus?.userEmail || 'Connecting...'}
            </p>
            {(systemStatus?.authMode === 'password' || authStatus?.authMode === 'password') && (
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium text-slate-400 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
                title="Sign out"
              >
                <LogOut className="h-3 w-3" />
                Sign out
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-400">
        Loading Kraken Creator Studio...
      </div>
    );
  }

  if (authStatus && !authStatus.authenticated) {
    return <LoginScreen authStatus={authStatus} onAuthenticated={bootstrap} />;
  }

  return (
    <div className="flex min-h-screen bg-transparent text-slate-100">
      {/* Desktop Left Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r border-slate-800/80 bg-[#0c0f17]/95 backdrop-blur-xl lg:block">
        {renderNavContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-black/75 backdrop-blur-sm lg:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileNavOpen(false);
          }}
        >
          <div className="h-full w-72 border-r border-slate-800 bg-[#0c0f17]">
            {renderNavContent()}
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Top Bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-800/80 bg-[#0b0e16]/90 px-4 py-3 backdrop-blur-md lg:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="rounded-lg border border-slate-800 p-2 text-slate-300 hover:bg-white/5 cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>
            <span className="font-display text-sm font-bold text-white">
              Kraken Creator Studio
            </span>
          </div>
          {systemStatus?.mockModeActive && <Badge tone="amber">Demo Mode</Badge>}
        </header>

        {/* Demo Mode Transparency Banner */}
        {systemStatus?.mockModeActive && (
          <div className="border-b border-amber-500/20 bg-amber-500/[0.07] px-4 py-2 text-xs text-amber-200 md:px-8">
            <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Demo Mode Active:</strong> Running with clearly labeled mock Replicate
                schemas &amp; simulated outputs because{' '}
                <code className="font-mono">REPLICATE_API_TOKEN</code> is not set in Worker
                secrets.
              </span>
              <button
                type="button"
                onClick={() => navigate('settings')}
                className="font-semibold text-amber-300 underline hover:text-amber-100 cursor-pointer"
              >
                View Integration Status
              </button>
            </div>
          </div>
        )}

        <main className="mx-auto w-full max-w-[1480px] flex-1 px-4 py-6 md:px-8 md:py-7">
          {page === 'dashboard' && (
            <DashboardPage
              systemStatus={systemStatus}
              models={models}
              recentJobs={recentJobs}
              recentAssets={galleryAssets}
              usage={usage}
              onNavigate={navigate}
            />
          )}

          {page === 'image-studio' && (
            <StudioWorkspace
              studioType="image"
              title="Image Studio"
              subtitle="Generate high-resolution stills with dynamic Replicate schemas, custom LoRAs, and automatic Telegram delivery."
              allowedCategories={['text-to-image', 'image-to-image', 'other']}
              models={models}
              prompts={prompts}
              characters={characters}
              collections={collections}
              galleryAssets={galleryAssets}
              handoff={handoff}
              onConsumeHandoff={() => setHandoff(null)}
              onNavigate={navigate}
              onReuseInStudio={triggerStudioHandoff}
              onDataChanged={() => void refreshActivityAndUsage()}
              onToast={pushToast}
            />
          )}

          {page === 'video-studio' && (
            <StudioWorkspace
              studioType="video"
              title="Video Studio"
              subtitle="Text-to-video and image-to-video generation using model-specific motion, frame rate, and duration controls."
              allowedCategories={['text-to-video', 'image-to-video']}
              models={models}
              prompts={prompts}
              characters={characters}
              collections={collections}
              galleryAssets={galleryAssets}
              handoff={handoff}
              onConsumeHandoff={() => setHandoff(null)}
              onNavigate={navigate}
              onReuseInStudio={triggerStudioHandoff}
              onDataChanged={() => void refreshActivityAndUsage()}
              onToast={pushToast}
            />
          )}

          {page === 'image-editing' && (
            <StudioWorkspace
              studioType="edit"
              title="Image Editing"
              subtitle="Instruction-guided editing, image-to-image transformations, inpainting, and high-resolution upscaling."
              allowedCategories={['image-editing', 'image-to-image', 'upscaling']}
              models={models}
              prompts={prompts}
              characters={characters}
              collections={collections}
              galleryAssets={galleryAssets}
              handoff={handoff}
              onConsumeHandoff={() => setHandoff(null)}
              onNavigate={navigate}
              onReuseInStudio={triggerStudioHandoff}
              onDataChanged={() => void refreshActivityAndUsage()}
              onToast={pushToast}
            />
          )}

          {page === 'gallery' && (
            <GalleryPage
              models={models}
              collections={collections}
              onRefreshCollections={refreshCollections}
              onReuseSettings={(asset) => {
                if (asset.job) {
                  triggerStudioHandoff({
                    targetStudio: asset.job.studioType,
                    modelId: asset.job.modelId,
                    params: asset.job.inputParams,
                  });
                }
              }}
              onReuseAsInput={(asset, targetStudio) =>
                triggerStudioHandoff({ targetStudio, inputAsset: asset })
              }
              onToast={pushToast}
            />
          )}

          {page === 'models' && (
            <ModelManagerPage
              models={models}
              mockModeActive={Boolean(systemStatus?.mockModeActive)}
              onRefreshModels={refreshModels}
              onOpenInStudio={(model) =>
                triggerStudioHandoff({
                  targetStudio: modelCategoryToStudio(model.category),
                  modelId: model.id,
                })
              }
              onToast={pushToast}
            />
          )}

          {page === 'characters' && (
            <CharacterProfilesPage
              characters={characters}
              models={models}
              onRefresh={refreshCharacters}
              onUseInStudio={(char) => {
                const prefModel = models.find((m) => m.id === char.preferredModelId);
                triggerStudioHandoff({
                  targetStudio: prefModel ? modelCategoryToStudio(prefModel.category) : 'image',
                  modelId: char.preferredModelId,
                  characterProfileId: char.id,
                  params: {
                    ...char.defaultParams,
                    ...(char.triggerWord ? { prompt: `${char.triggerWord}, ` } : {}),
                  },
                });
              }}
              onToast={pushToast}
            />
          )}

          {page === 'prompts' && (
            <PromptLibraryPage
              prompts={prompts}
              models={models}
              characters={characters}
              onRefresh={refreshPrompts}
              onLoadInStudio={(p) => {
                const prefModel = models.find((m) => m.id === p.preferredModelId);
                triggerStudioHandoff({
                  targetStudio: prefModel ? modelCategoryToStudio(prefModel.category) : 'image',
                  modelId: p.preferredModelId,
                  characterProfileId: p.characterProfileId,
                  params: {
                    ...p.savedParams,
                    prompt: p.promptText,
                    ...(p.negativePrompt ? { negative_prompt: p.negativePrompt } : {}),
                  },
                });
              }}
              onToast={pushToast}
            />
          )}

          {page === 'history' && (
            <GenerationHistoryPage
              models={models}
              onDuplicateJob={(job) =>
                triggerStudioHandoff({
                  targetStudio: job.studioType,
                  modelId: job.modelId,
                  params: job.inputParams,
                })
              }
              onToast={pushToast}
            />
          )}

          {page === 'usage' && (
            <UsageCostsPage
              usage={usage}
              onRefresh={refreshActivityAndUsage}
              onToast={pushToast}
            />
          )}

          {page === 'settings' && (
            <SettingsPage
              systemStatus={systemStatus}
              onRefreshSystem={refreshSystem}
              onToast={pushToast}
            />
          )}
        </main>
      </div>

      {/* Toast Stack */}
      <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cn(
              'pointer-events-auto flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium shadow-xl backdrop-blur-md',
              t.tone === 'success' &&
                'border-emerald-500/40 bg-emerald-950/90 text-emerald-100',
              t.tone === 'error' && 'border-rose-500/40 bg-rose-950/90 text-rose-100',
              t.tone === 'info' && 'border-violet-500/40 bg-[#151929]/95 text-slate-100',
            )}
          >
            <span>{t.message}</span>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
              className="rounded p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
