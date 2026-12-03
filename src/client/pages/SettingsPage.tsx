import { useEffect, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Copy,
  Cpu,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
} from 'lucide-react';
import type {
  AppSettingsBundle,
  SystemStatus,
  TelegramDeliveryRecord,
} from '../../shared/types';
import { api } from '../lib/api';
import { formatBytes, formatRelativeTime } from '../lib/utils';
import {
  Badge,
  Button,
  Card,
  Switch,
  TelegramStatusBadge,
} from '../components/ui/primitives';

interface SettingsPageProps {
  systemStatus: SystemStatus | null;
  onRefreshSystem: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export function SettingsPage({
  systemStatus,
  onRefreshSystem,
  onToast,
}: SettingsPageProps) {
  const [settings, setSettings] = useState<AppSettingsBundle | null>(null);
  const [deliveries, setDeliveries] = useState<TelegramDeliveryRecord[]>([]);
  const [saving, setSaving] = useState(false);
  const [testingReplicate, setTestingReplicate] = useState(false);
  const [testingTelegram, setTestingTelegram] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const loadAll = async () => {
    try {
      const [sRes, dRes] = await Promise.all([
        api.getSettings(),
        api.listTelegramDeliveries(40),
      ]);
      setSettings(sRes.settings);
      setDeliveries(dRes.deliveries);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load settings.', 'error');
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleSaveTelegram = async () => {
    if (!settings) return;
    setSaving(true);
    try {
      const res = await api.updateSettings({ telegram: settings.telegram });
      setSettings(res.settings);
      onToast('Telegram delivery preferences saved.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestReplicate = async () => {
    setTestingReplicate(true);
    try {
      const res = await api.testReplicate();
      if (res.ok) {
        onToast(`Replicate verified: ${res.accountLabel}`, 'success');
      } else {
        onToast(res.error || 'Replicate verification failed.', 'error');
      }
      await onRefreshSystem();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Replicate test failed.', 'error');
    } finally {
      setTestingReplicate(false);
    }
  };

  const handleTestTelegram = async () => {
    setTestingTelegram(true);
    try {
      const res = await api.testTelegram();
      if (res.ok) {
        onToast(
          res.mocked
            ? 'Demo Telegram test logged (set TELEGRAM_BOT_TOKEN & TELEGRAM_CHAT_ID secrets for live send).'
            : 'Test message delivered to your Telegram chat!',
          'success',
        );
      } else {
        onToast(res.error || 'Telegram test failed.', 'error');
      }
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Telegram test failed.', 'error');
    } finally {
      setTestingTelegram(false);
    }
  };

  const handleRetryDelivery = async (deliveryId: string) => {
    setRetryingId(deliveryId);
    try {
      const res = await api.retryTelegramDelivery(deliveryId);
      if (res.ok) {
        onToast('Retry succeeded — media sent to Telegram.', 'success');
      } else {
        onToast(res.error || 'Retry failed.', 'error');
      }
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Retry failed.', 'error');
    } finally {
      setRetryingId(null);
    }
  };

  const updateTg = (patch: Partial<AppSettingsBundle['telegram']>) => {
    if (!settings) return;
    setSettings({
      ...settings,
      telegram: { ...settings.telegram, ...patch },
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Studio Settings &amp; Integrations</h1>
        <p className="mt-1 text-sm text-slate-400">
          Configure automatic Telegram media delivery, test live API secrets, and inspect
          Cloudflare Access &amp; Replicate webhook security.
        </p>
      </div>

      {/* Integration Health Row */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Telegram Settings */}
        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/15 text-blue-400">
                <Bot className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-white">Telegram Bot Integration</h2>
                <p className="text-xs text-slate-400">
                  Uses Worker secrets <code className="font-mono">TELEGRAM_BOT_TOKEN</code> &amp;{' '}
                  <code className="font-mono">TELEGRAM_CHAT_ID</code>
                </p>
              </div>
            </div>
            <Badge tone={systemStatus?.telegramConfigured ? 'emerald' : 'amber'}>
              {systemStatus?.telegramConfigured ? 'Secrets Configured' : 'Demo Simulation'}
            </Badge>
          </div>

          {settings && (
            <div className="mt-4 space-y-3">
              {[
                {
                  key: 'enabled' as const,
                  title: 'Enable Telegram Integration',
                  desc: 'Master switch for automatic and failure Telegram alerts.',
                },
                {
                  key: 'manualOnly' as const,
                  title: 'Manual Delivery Only',
                  desc: 'Disable automatic sending; deliver only when you click Send to Telegram.',
                },
                {
                  key: 'autoSendImages' as const,
                  title: 'Automatically Send Completed Images',
                  desc: 'Uses sendPhoto (≤10 MB), sendMediaGroup, or sendDocument fallback.',
                },
                {
                  key: 'autoSendVideos' as const,
                  title: 'Automatically Send Completed Videos',
                  desc: 'Uses sendVideo (≤50 MB) or secure studio link for >50 MB videos.',
                },
                {
                  key: 'includeMetadata' as const,
                  title: 'Include Generation Metadata in Captions',
                  desc: 'Model name, Generation ID, completion time, seed, and cost.',
                },
                {
                  key: 'includePrompt' as const,
                  title: 'Include Prompt Text in Captions',
                  desc: 'Disabled by default for privacy. Enable to append prompts to captions.',
                },
                {
                  key: 'sendFailureNotifications' as const,
                  title: 'Send Failure Notifications',
                  desc: 'Notify your Telegram chat if an async generation job fails.',
                },
              ].map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-800/80 bg-[#0b0e16] px-3.5 py-2.5"
                >
                  <div>
                    <p className="text-xs font-medium text-slate-200">{item.title}</p>
                    <p className="text-[11px] text-slate-400">{item.desc}</p>
                  </div>
                  <Switch
                    checked={settings.telegram[item.key]}
                    onCheckedChange={(checked) => updateTg({ [item.key]: checked })}
                  />
                </div>
              ))}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
                <Button
                  variant="secondary"
                  size="sm"
                  loading={testingTelegram}
                  onClick={() => void handleTestTelegram()}
                >
                  <Send className="h-3.5 w-3.5 text-blue-400" />
                  Send Test Message
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  loading={saving}
                  onClick={() => void handleSaveTelegram()}
                >
                  <Save className="h-3.5 w-3.5" />
                  Save Telegram Settings
                </Button>
              </div>
            </div>
          )}
        </Card>

        {/* Replicate, Webhooks & Security Status */}
        <div className="space-y-6">
          <Card className="p-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/15 text-violet-400">
                  <Cpu className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-white">Replicate Provider</h2>
                  <p className="text-xs text-slate-400">
                    Token stored exclusively in Worker secret{' '}
                    <code className="font-mono">REPLICATE_API_TOKEN</code>
                  </p>
                </div>
              </div>
              <Badge tone={systemStatus?.replicateConfigured ? 'emerald' : 'amber'}>
                {systemStatus?.replicateConfigured ? 'Live Connected' : 'Demo Mode'}
              </Badge>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div className="rounded-xl border border-slate-800 bg-[#0b0e16] p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-400">
                    Verified Webhook Receiver Endpoint
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (systemStatus?.webhookEndpoint) {
                        void navigator.clipboard.writeText(systemStatus.webhookEndpoint);
                        onToast('Webhook URL copied.', 'info');
                      }
                    }}
                    className="inline-flex items-center gap-1 text-[11px] text-violet-400 hover:text-violet-300 cursor-pointer"
                  >
                    <Copy className="h-3 w-3" /> Copy
                  </button>
                </div>
                <p className="mt-1 break-all font-mono text-xs text-slate-200">
                  {systemStatus?.webhookEndpoint || 'https://studio.kbkcompanies.com/api/webhooks/replicate'}
                </p>
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Verified with HMAC-SHA256 (<code className="font-mono">webhook-id</code>,{' '}
                  <code className="font-mono">webhook-timestamp</code>,{' '}
                  <code className="font-mono">webhook-signature</code>) and deduplicated in D1.
                </p>
              </div>

              <div className="flex justify-end">
                <Button
                  size="sm"
                  variant="secondary"
                  loading={testingReplicate}
                  onClick={() => void handleTestReplicate()}
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-violet-400" />
                  Test Replicate Connection
                </Button>
              </div>
            </div>
          </Card>

          <Card className="p-5">
            <div className="flex items-center gap-2.5 border-b border-slate-800 pb-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-white">Security &amp; Access</h2>
                <p className="text-xs text-slate-400">
                  Cloudflare Access Zero Trust &amp; private R2 media boundary
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between py-1">
                <span className="text-slate-400">Authenticated User</span>
                <span className="font-mono text-slate-200">{systemStatus?.userEmail || '—'}</span>
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-slate-400">Auth Verification Mode</span>
                <Badge
                  tone={
                    systemStatus?.authMode === 'cloudflare-access' ||
                    systemStatus?.authMode === 'password'
                      ? 'emerald'
                      : 'blue'
                  }
                >
                  {systemStatus?.authMode || 'dev-bypass'}
                </Badge>
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-slate-400">Environment</span>
                <span className="font-mono text-slate-200">{systemStatus?.environment || 'development'}</span>
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-slate-400">Private R2 Serving</span>
                <Badge tone="emerald">Authenticated Worker Route Only</Badge>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Telegram Delivery Log */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-white">Telegram Delivery History</h2>
            <p className="text-xs text-slate-400">
              Tracked independently from generation status. Failed deliveries can be retried
              without re-running the model.
            </p>
          </div>
          <Button size="xs" variant="ghost" onClick={() => void loadAll()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-[#0b0e16] text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-5 py-3">Status</th>
                <th className="px-4 py-3">Method</th>
                <th className="px-4 py-3">Trigger</th>
                <th className="px-4 py-3">Size</th>
                <th className="px-4 py-3">Details / Error</th>
                <th className="px-4 py-3">Time</th>
                <th className="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {deliveries.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-slate-500">
                    No Telegram deliveries yet. Click &ldquo;Send Test Message&rdquo; above to
                    verify your bot connection.
                  </td>
                </tr>
              ) : (
                deliveries.map((d) => (
                  <tr key={d.id} className="hover:bg-white/[0.02]">
                    <td className="px-5 py-3">
                      <TelegramStatusBadge status={d.status} />
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-200">{d.method}</td>
                    <td className="px-4 py-3 capitalize text-slate-300">{d.triggerType}</td>
                    <td className="px-4 py-3 font-mono text-slate-400">
                      {d.fileSizeBytes ? formatBytes(d.fileSizeBytes) : '—'}
                    </td>
                    <td className="max-w-xs px-4 py-3">
                      {d.errorMessage ? (
                        <span className="text-rose-400">{d.errorMessage}</span>
                      ) : (
                        <span className="line-clamp-1 text-slate-400">
                          {d.telegramMessageId ? `Msg #${d.telegramMessageId}` : d.caption || 'OK'}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-400">{formatRelativeTime(d.createdAt)}</td>
                    <td className="px-5 py-3 text-right">
                      {d.status === 'failed' && d.jobId && (
                        <Button
                          size="xs"
                          variant="secondary"
                          loading={retryingId === d.id}
                          onClick={() => void handleRetryDelivery(d.id)}
                        >
                          Retry
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
