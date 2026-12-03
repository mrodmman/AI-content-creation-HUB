import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Cpu,
  Database,
  Film,
  HardDrive,
  Image as ImageIcon,
  Layers,
  ShieldCheck,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type {
  GenerationJob,
  MediaAsset,
  StudioModel,
  SystemStatus,
  UsageSummary,
} from '../../shared/types';
import { formatBytes, formatCurrency, formatRelativeTime } from '../lib/utils';
import { Badge, Button, Card, JobStatusBadge, TelegramStatusBadge } from '../components/ui/primitives';

interface DashboardPageProps {
  systemStatus: SystemStatus | null;
  models: StudioModel[];
  recentJobs: GenerationJob[];
  recentAssets: MediaAsset[];
  usage: UsageSummary | null;
  onNavigate: (page: string) => void;
}

export function DashboardPage({
  systemStatus,
  models,
  recentJobs,
  recentAssets,
  usage,
  onNavigate,
}: DashboardPageProps) {
  const activeJobs = recentJobs.filter(
    (j) => j.status === 'pending' || j.status === 'starting' || j.status === 'processing',
  );
  const enabledModelsCount = models.filter((m) => m.isEnabled).length;

  const quickLaunch = [
    {
      page: 'image-studio',
      title: 'Image Studio',
      desc: 'Generate stills with FLUX, SDXL, and custom trained LoRAs.',
      icon: Sparkles,
      accent: 'from-violet-600/25 to-indigo-600/10 border-violet-500/25',
      iconColor: 'text-violet-300',
    },
    {
      page: 'video-studio',
      title: 'Video Studio',
      desc: 'Synthesize cinematic text-to-video & animate Gallery stills.',
      icon: Film,
      accent: 'from-blue-600/25 to-cyan-600/10 border-blue-500/25',
      iconColor: 'text-blue-300',
    },
    {
      page: 'image-editing',
      title: 'Image Editing',
      desc: 'Instruction edits, inpainting, img2img, and 4x upscaling.',
      icon: Wand2,
      accent: 'from-fuchsia-600/20 to-violet-600/10 border-fuchsia-500/25',
      iconColor: 'text-fuchsia-300',
    },
    {
      page: 'models',
      title: 'Import Replicate Model',
      desc: 'Paste any Replicate URL to import its live OpenAPI schema.',
      icon: Layers,
      accent: 'from-sky-600/20 to-blue-600/10 border-sky-500/25',
      iconColor: 'text-sky-300',
    },
  ];

  const monthPct =
    usage && usage.budget.monthlyLimitUsd > 0
      ? Math.min(100, (usage.monthEstimatedCostUsd / usage.budget.monthlyLimitUsd) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* Studio Hero Banner */}
      <div className="studio-panel relative overflow-hidden rounded-2xl p-6 md:p-8">
        <div className="pointer-events-none absolute -right-12 -top-16 h-64 w-64 rounded-full bg-violet-600/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 right-32 h-56 w-56 rounded-full bg-blue-500/15 blur-3xl" />

        <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="max-w-2xl space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="violet">Cloudflare Workers + D1 + R2</Badge>
              {systemStatus?.mockModeActive ? (
                <Badge tone="amber">Demo Mode Active</Badge>
              ) : (
                <Badge tone="emerald">Live Replicate Connected</Badge>
              )}
            </div>
            <h1 className="text-3xl font-extrabold tracking-tight text-white md:text-4xl">
              Kraken Creator Studio
            </h1>
            <p className="text-sm leading-relaxed text-slate-300">
              Your private, always-online creative workstation for Replicate image &amp; video
              generation, custom LoRA workflows, permanent private R2 storage, and automatic
              Telegram media delivery.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <Button variant="primary" size="lg" onClick={() => onNavigate('image-studio')}>
              <Sparkles className="h-4 w-4" />
              Launch Image Studio
            </Button>
            <Button variant="secondary" size="lg" onClick={() => onNavigate('video-studio')}>
              <Film className="h-4 w-4 text-blue-400" />
              Video Studio
            </Button>
          </div>
        </div>
      </div>

      {/* Quick Launch Workspaces */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {quickLaunch.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.page}
              type="button"
              onClick={() => onNavigate(item.page)}
              className={`group flex flex-col justify-between rounded-2xl border bg-gradient-to-br p-5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-violet-400/50 cursor-pointer ${item.accent}`}
            >
              <div>
                <div className="mb-3.5 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-black/35 ring-1 ring-white/10">
                  <Icon className={`h-5 w-5 ${item.iconColor}`} />
                </div>
                <h2 className="text-base font-semibold text-white">{item.title}</h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-300/85">{item.desc}</p>
              </div>
              <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-slate-200 group-hover:text-white">
                Open workspace
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </span>
            </button>
          );
        })}
      </div>

      {/* Key Metrics + Pipeline Health */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.5fr_1fr]">
        {/* Recent Creations Visual Showcase */}
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-white">Recent Creations</h2>
              <p className="text-xs text-slate-400">
                Stored permanently in your private Cloudflare R2 bucket
              </p>
            </div>
            <Button size="xs" variant="ghost" onClick={() => onNavigate('gallery')}>
              Open Gallery →
            </Button>
          </div>

          {recentAssets.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 py-12 text-center">
              <ImageIcon className="mb-2.5 h-8 w-8 text-slate-600" />
              <p className="text-sm font-medium text-slate-300">No creations stored yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Generate your first image or video to see it archived here automatically.
              </p>
              <Button
                size="sm"
                variant="primary"
                className="mt-4"
                onClick={() => onNavigate('image-studio')}
              >
                Create First Image
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {recentAssets.slice(0, 8).map((asset) => (
                <button
                  key={asset.id}
                  type="button"
                  onClick={() => onNavigate('gallery')}
                  className="group relative aspect-square overflow-hidden rounded-xl border border-slate-800 bg-[#080a10] text-left cursor-pointer"
                >
                  {asset.mediaType === 'video' ? (
                    <video src={asset.url} muted className="h-full w-full object-cover" />
                  ) : (
                    <img
                      src={asset.url}
                      alt={asset.title}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  )}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent p-2.5">
                    <p className="truncate text-[11px] font-medium text-white">{asset.title}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </Card>

        {/* System Health & Budget Status */}
        <div className="space-y-6">
          <Card className="p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">Studio Pipeline Health</h2>
              <Button size="xs" variant="ghost" onClick={() => onNavigate('settings')}>
                Configure
              </Button>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-[#0b0e16] px-3.5 py-2.5">
                <span className="flex items-center gap-2 text-slate-300">
                  <Cpu className="h-4 w-4 text-violet-400" />
                  Replicate Provider
                </span>
                {systemStatus?.replicateConfigured ? (
                  <Badge tone="emerald">Live Token Set</Badge>
                ) : (
                  <Badge tone="amber">Demo Mode</Badge>
                )}
              </div>

              <div className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-[#0b0e16] px-3.5 py-2.5">
                <span className="flex items-center gap-2 text-slate-300">
                  <Bot className="h-4 w-4 text-blue-400" />
                  Telegram Bot Delivery
                </span>
                {systemStatus?.telegramConfigured ? (
                  <Badge tone="emerald">Bot Connected</Badge>
                ) : (
                  <Badge tone="amber">Simulated</Badge>
                )}
              </div>

              <div className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-[#0b0e16] px-3.5 py-2.5">
                <span className="flex items-center gap-2 text-slate-300">
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  Authentication
                </span>
                <Badge
                  tone={
                    systemStatus?.authMode === 'cloudflare-access' ||
                    systemStatus?.authMode === 'password'
                      ? 'emerald'
                      : 'blue'
                  }
                >
                  {systemStatus?.authMode === 'cloudflare-access'
                    ? 'Cloudflare Access'
                    : systemStatus?.authMode === 'password'
                      ? 'Password Protected'
                      : 'Local Dev Bypass'}
                </Badge>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-[#0b0e16] px-3.5 py-2.5">
                <span className="flex items-center gap-2 text-slate-300">
                  <Database className="h-4 w-4 text-sky-400" />
                  D1 &amp; Models
                </span>
                <span className="font-mono text-slate-200">{enabledModelsCount} enabled</span>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-[#0b0e16] px-3.5 py-2.5">
                <span className="flex items-center gap-2 text-slate-300">
                  <HardDrive className="h-4 w-4 text-violet-400" />
                  Private R2 Storage
                </span>
                <span className="font-mono text-slate-200">
                  {formatBytes(usage?.storageBytesUsed ?? 0)} ({usage?.storageAssetCount ?? 0} files)
                </span>
              </div>
            </div>
          </Card>

          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Monthly Budget Tracker</h2>
              <button
                type="button"
                onClick={() => onNavigate('usage')}
                className="text-xs text-violet-400 hover:text-violet-300 cursor-pointer"
              >
                Details →
              </button>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-xl font-bold text-white">
                {formatCurrency(usage?.monthEstimatedCostUsd ?? 0)}
              </span>
              <span className="text-xs text-slate-400">
                of {formatCurrency(usage?.budget.monthlyLimitUsd ?? 100)} est. monthly limit
              </span>
            </div>
            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-violet-500 to-blue-500 transition-all"
                style={{ width: `${monthPct}%` }}
              />
            </div>
            <div className="mt-3 flex justify-between text-[11px] text-slate-400">
              <span>Today: {usage?.todayCount ?? 0} runs</span>
              <span>Telegram sent: {usage?.telegramSentCount ?? 0}</span>
            </div>
          </Card>
        </div>
      </div>

      {/* Active & Recent Jobs Monitor */}
      <Card className="p-5">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-white">Recent Generation Activity</h2>
            {activeJobs.length > 0 && (
              <Badge tone="violet">{activeJobs.length} running</Badge>
            )}
          </div>
          <Button size="xs" variant="ghost" onClick={() => onNavigate('history')}>
            View all jobs →
          </Button>
        </div>

        {recentJobs.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">
            No generation jobs submitted yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {recentJobs.slice(0, 5).map((job) => (
              <div
                key={job.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <JobStatusBadge status={job.status} />
                    <span className="font-medium text-slate-100">{job.modelDisplayName}</span>
                    {job.telegramDeliveries[0] && (
                      <TelegramStatusBadge status={job.telegramDeliveries[0].status} />
                    )}
                  </div>
                  <p className="mt-1 truncate text-xs text-slate-400">
                    {job.prompt || '(No text prompt)'}
                  </p>
                </div>
                <div className="flex items-center gap-4 text-xs text-slate-400">
                  <span className="font-mono">
                    {formatCurrency(job.confirmedCostUsd ?? job.estimatedCostUsd)}
                  </span>
                  <span>{formatRelativeTime(job.createdAt)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

export { CheckCircle2 };
