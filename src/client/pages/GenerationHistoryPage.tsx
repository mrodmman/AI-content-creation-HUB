import { useEffect, useState } from 'react';
import {
  Clock,
  Copy,
  RefreshCw,
  Send,
  StopCircle,
} from 'lucide-react';
import type { GenerationJob, StudioModel } from '../../shared/types';
import { api } from '../lib/api';
import { formatCurrency, formatRelativeTime } from '../lib/utils';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  JobStatusBadge,
  Select,
  TelegramStatusBadge,
} from '../components/ui/primitives';

interface GenerationHistoryPageProps {
  models: StudioModel[];
  onDuplicateJob: (job: GenerationJob) => void;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export function GenerationHistoryPage({
  models,
  onDuplicateJob,
  onToast,
}: GenerationHistoryPageProps) {
  const [jobs, setJobs] = useState<GenerationJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [studioFilter, setStudioFilter] = useState('all');
  const [modelFilter, setModelFilter] = useState('all');
  const [busyJobId, setBusyJobId] = useState<string | null>(null);

  const loadJobs = async () => {
    setLoading(true);
    try {
      const res = await api.listGenerations({
        status: statusFilter,
        studioType: studioFilter,
        modelId: modelFilter,
        limit: 80,
      });
      setJobs(res.jobs);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load generation history.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadJobs();
  }, [statusFilter, studioFilter, modelFilter]);

  const handlePoll = async (jobId: string) => {
    setBusyJobId(jobId);
    try {
      const { job } = await api.pollGeneration(jobId);
      setJobs((prev) => prev.map((item) => (item.id === job.id ? job : item)));
      onToast(`Synced status: ${job.status}`, 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to refresh status.', 'error');
    } finally {
      setBusyJobId(null);
    }
  };

  const handleCancel = async (jobId: string) => {
    setBusyJobId(jobId);
    try {
      const { job } = await api.cancelGeneration(jobId);
      setJobs((prev) => prev.map((item) => (item.id === job.id ? job : item)));
      onToast('Generation canceled.', 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Cancel failed.', 'error');
    } finally {
      setBusyJobId(null);
    }
  };

  const handleSendTelegram = async (job: GenerationJob) => {
    setBusyJobId(job.id);
    try {
      const res = await api.sendGenerationToTelegram(job.id);
      setJobs((prev) => prev.map((item) => (item.id === res.job.id ? res.job : item)));
      if (res.ok) {
        onToast('Sent media to Telegram.', 'success');
      } else {
        onToast(res.error || 'Telegram delivery failed.', 'error');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Telegram delivery failed.', 'error');
    } finally {
      setBusyJobId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Generation History</h1>
          <p className="mt-1 text-sm text-slate-400">
            Track asynchronous Replicate prediction lifecycles, costs, and independent Telegram
            delivery status.
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => void loadJobs()}>
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      {/* Filters */}
      <Card className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-3">
        <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="all">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="starting">Starting</option>
          <option value="processing">Processing</option>
          <option value="succeeded">Completed</option>
          <option value="failed">Failed</option>
          <option value="canceled">Canceled</option>
        </Select>

        <Select value={studioFilter} onChange={(e) => setStudioFilter(e.target.value)}>
          <option value="all">All Studios</option>
          <option value="image">Image Studio</option>
          <option value="video">Video Studio</option>
          <option value="edit">Image Editing</option>
        </Select>

        <Select value={modelFilter} onChange={(e) => setModelFilter(e.target.value)}>
          <option value="all">All Models</option>
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.displayName}
            </option>
          ))}
        </Select>
      </Card>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-2xl border border-slate-800 bg-[#121622]"
            />
          ))}
        </div>
      ) : jobs.length === 0 ? (
        <EmptyState
          icon={<Clock className="h-6 w-6" />}
          title="No generation jobs recorded"
          description="Submit a generation from Image Studio, Video Studio, or Image Editing to monitor it here."
        />
      ) : (
        <div className="space-y-3">
          {jobs.map((job) => {
            const active =
              job.status === 'pending' ||
              job.status === 'starting' ||
              job.status === 'processing';
            const latestTg = job.telegramDeliveries[0];

            return (
              <Card key={job.id} className="p-4">
                <div className="flex flex-col gap-4 md:flex-row md:items-center">
                  {/* Thumbnails */}
                  <div className="flex shrink-0 items-center gap-2">
                    {job.assets.length > 0 ? (
                      job.assets.slice(0, 2).map((a) => (
                        <div
                          key={a.id}
                          className="h-18 w-18 overflow-hidden rounded-xl border border-slate-800 bg-[#080a10]"
                        >
                          {a.mediaType === 'video' ? (
                            <video src={a.url} muted className="h-full w-full object-cover" />
                          ) : (
                            <img src={a.url} alt={a.title} className="h-full w-full object-cover" />
                          )}
                        </div>
                      ))
                    ) : (
                      <div className="flex h-18 w-18 items-center justify-center rounded-xl border border-dashed border-slate-800 bg-[#080a10] text-[10px] text-slate-500">
                        {job.studioType.toUpperCase()}
                      </div>
                    )}
                  </div>

                  {/* Metadata */}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <JobStatusBadge status={job.status} />
                      <span className="text-sm font-semibold text-white">
                        {job.modelDisplayName}
                      </span>
                      <Badge tone="neutral">{job.studioType}</Badge>
                      {job.isMock && <Badge tone="amber">Demo</Badge>}
                      {latestTg && <TelegramStatusBadge status={latestTg.status} />}
                    </div>

                    <p className="line-clamp-2 text-xs text-slate-300">
                      {job.prompt || '(No text prompt)'}
                    </p>

                    {job.errorMessage && (
                      <p className="text-xs text-rose-400">Error: {job.errorMessage}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-slate-500">
                      <span>Job: {job.id.slice(0, 8)}</span>
                      {job.providerPredictionId && (
                        <span>Pred: {job.providerPredictionId.slice(0, 14)}</span>
                      )}
                      {job.seed !== null && <span>Seed: {job.seed}</span>}
                      <span>
                        {job.confirmedCostUsd !== null ? 'Cost' : 'Est.'}:{' '}
                        {formatCurrency(job.confirmedCostUsd ?? job.estimatedCostUsd)}
                      </span>
                      {job.predictTimeSec !== null && (
                        <span>GPU: {job.predictTimeSec.toFixed(1)}s</span>
                      )}
                      <span>{formatRelativeTime(job.createdAt)}</span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-2">
                    {active && (
                      <>
                        <Button
                          size="xs"
                          variant="outline"
                          loading={busyJobId === job.id}
                          onClick={() => void handlePoll(job.id)}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Poll
                        </Button>
                        <Button
                          size="xs"
                          variant="danger"
                          loading={busyJobId === job.id}
                          onClick={() => void handleCancel(job.id)}
                        >
                          <StopCircle className="h-3.5 w-3.5" />
                          Cancel
                        </Button>
                      </>
                    )}

                    {job.status === 'succeeded' && job.assets.length > 0 && (
                      <Button
                        size="xs"
                        variant="secondary"
                        loading={busyJobId === job.id}
                        onClick={() => void handleSendTelegram(job)}
                      >
                        <Send className="h-3.5 w-3.5 text-blue-400" />
                        {latestTg?.status === 'failed' ? 'Retry Telegram' : 'Send Telegram'}
                      </Button>
                    )}

                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => onDuplicateJob(job)}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Duplicate
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
