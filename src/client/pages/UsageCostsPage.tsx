import React, { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  DollarSign,
  HardDrive,
  Save,
} from 'lucide-react';
import type { BudgetSettings, UsageSummary } from '../../shared/types';
import { api } from '../lib/api';
import { formatBytes, formatCurrency } from '../lib/utils';
import { Badge, Button, Card, Input, Switch } from '../components/ui/primitives';

interface UsageCostsPageProps {
  usage: UsageSummary | null;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export function UsageCostsPage({ usage, onRefresh, onToast }: UsageCostsPageProps) {
  const [budgetDraft, setBudgetDraft] = useState<BudgetSettings>({
    dailyLimitUsd: 10,
    monthlyLimitUsd: 100,
    expensiveConfirmThresholdUsd: 0.25,
    enforceHardStop: false,
  });
  const [savingBudget, setSavingBudget] = useState(false);

  useEffect(() => {
    if (usage?.budget) {
      setBudgetDraft(usage.budget);
    }
  }, [usage?.budget]);

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBudget(true);
    try {
      await api.updateSettings({ budget: budgetDraft });
      await onRefresh();
      onToast('Budget limits updated.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save budget limits.', 'error');
    } finally {
      setSavingBudget(false);
    }
  };

  const successRate =
    usage && usage.totalCount > 0
      ? Math.round((usage.succeededCount / usage.totalCount) * 100)
      : 100;
  const tgTotal = (usage?.telegramSentCount ?? 0) + (usage?.telegramFailedCount ?? 0);
  const tgSuccessRate =
    tgTotal > 0 ? Math.round(((usage?.telegramSentCount ?? 0) / tgTotal) * 100) : 100;

  const dailyPct =
    usage && budgetDraft.dailyLimitUsd > 0
      ? Math.min(100, (usage.todayEstimatedCostUsd / budgetDraft.dailyLimitUsd) * 100)
      : 0;
  const monthPct =
    usage && budgetDraft.monthlyLimitUsd > 0
      ? Math.min(100, (usage.monthEstimatedCostUsd / budgetDraft.monthlyLimitUsd) * 100)
      : 0;

  const maxDailyRuns = Math.max(
    1,
    ...(usage?.dailySeries.map((d) => d.totalRuns) ?? [1]),
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Usage &amp; Costs</h1>
        <p className="mt-1 text-sm text-slate-400">
          Monitor daily and monthly runs, private R2 storage usage, Telegram delivery reliability,
          and budget guardrails. Estimated model pricing is clearly separated from confirmed
          provider billing.
        </p>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Generations (Today / Month)</span>
            <Activity className="h-4 w-4 text-violet-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-white">
            {usage?.todayCount ?? 0}{' '}
            <span className="text-sm font-normal text-slate-500">/ {usage?.monthCount ?? 0}</span>
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {successRate}% success ({usage?.succeededCount ?? 0} ok, {usage?.failedCount ?? 0} failed)
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Est. Spend (Month)</span>
            <DollarSign className="h-4 w-4 text-blue-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-white">
            {formatCurrency(usage?.monthEstimatedCostUsd ?? 0)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Confirmed billed:{' '}
            <span className="font-mono text-slate-200">
              {usage && usage.monthConfirmedCostUsd > 0
                ? formatCurrency(usage.monthConfirmedCostUsd)
                : 'Not reported by API'}
            </span>
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Private R2 Storage</span>
            <HardDrive className="h-4 w-4 text-violet-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-white">
            {formatBytes(usage?.storageBytesUsed ?? 0)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {usage?.storageAssetCount ?? 0} stored media files (10 GB R2 free tier)
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Telegram Delivery</span>
            <Bot className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-white">{tgSuccessRate}%</p>
          <p className="mt-1 text-xs text-slate-400">
            {usage?.telegramSentCount ?? 0} sent • {usage?.telegramFailedCount ?? 0} failed
          </p>
        </Card>
      </div>

      {/* Budget Progress & Controls */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-base font-semibold text-white">Daily &amp; Monthly Budget Limits</h2>
          <p className="mt-1 text-xs text-slate-400">
            Track estimated generation spend and require explicit confirmation for expensive runs.
          </p>

          <div className="mt-4 space-y-4">
            <div>
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">Daily Estimated Spend</span>
                <span className="font-mono text-slate-200">
                  {formatCurrency(usage?.todayEstimatedCostUsd ?? 0)} /{' '}
                  {formatCurrency(budgetDraft.dailyLimitUsd)}
                </span>
              </div>
              <div className="mt-1.5 h-2 rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-500 to-blue-500"
                  style={{ width: `${dailyPct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">Monthly Estimated Spend</span>
                <span className="font-mono text-slate-200">
                  {formatCurrency(usage?.monthEstimatedCostUsd ?? 0)} /{' '}
                  {formatCurrency(budgetDraft.monthlyLimitUsd)}
                </span>
              </div>
              <div className="mt-1.5 h-2 rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-blue-500 to-violet-500"
                  style={{ width: `${monthPct}%` }}
                />
              </div>
            </div>
          </div>

          <form onSubmit={handleSaveBudget} className="mt-5 space-y-3 border-t border-slate-800 pt-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-slate-300">Daily Limit (USD)</label>
                <Input
                  type="number"
                  step="0.5"
                  min="0"
                  value={budgetDraft.dailyLimitUsd}
                  onChange={(e) =>
                    setBudgetDraft({
                      ...budgetDraft,
                      dailyLimitUsd: Number.parseFloat(e.target.value) || 0,
                    })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">Monthly Limit (USD)</label>
                <Input
                  type="number"
                  step="1"
                  min="0"
                  value={budgetDraft.monthlyLimitUsd}
                  onChange={(e) =>
                    setBudgetDraft({
                      ...budgetDraft,
                      monthlyLimitUsd: Number.parseFloat(e.target.value) || 0,
                    })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">Confirm Over (USD)</label>
                <Input
                  type="number"
                  step="0.05"
                  min="0"
                  value={budgetDraft.expensiveConfirmThresholdUsd}
                  onChange={(e) =>
                    setBudgetDraft({
                      ...budgetDraft,
                      expensiveConfirmThresholdUsd: Number.parseFloat(e.target.value) || 0,
                    })
                  }
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-[#0b0e16] px-3.5 py-2.5">
              <div>
                <p className="text-xs font-medium text-slate-200">Enforce Hard Budget Stop</p>
                <p className="text-[11px] text-slate-400">
                  Block new runs automatically when estimated spend exceeds daily or monthly limits.
                </p>
              </div>
              <Switch
                checked={budgetDraft.enforceHardStop}
                onCheckedChange={(checked) =>
                  setBudgetDraft({ ...budgetDraft, enforceHardStop: checked })
                }
              />
            </div>

            <div className="flex justify-end">
              <Button type="submit" variant="primary" size="sm" loading={savingBudget}>
                <Save className="h-3.5 w-3.5" />
                Save Budget Guardrails
              </Button>
            </div>
          </form>
        </Card>

        {/* Daily Activity Chart */}
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-white">Daily Activity (Last 14 Days)</h2>
              <p className="text-xs text-slate-400">Runs per day across all studios</p>
            </div>
            <BarChart3 className="h-4.5 w-4.5 text-violet-400" />
          </div>

          {!usage || usage.dailySeries.length === 0 ? (
            <p className="py-16 text-center text-xs text-slate-500">
              No usage activity recorded yet.
            </p>
          ) : (
            <div className="flex h-52 items-end gap-2 pt-4">
              {usage.dailySeries.map((day) => {
                const heightPct = Math.max(8, Math.round((day.totalRuns / maxDailyRuns) * 100));
                return (
                  <div key={day.date} className="flex flex-1 flex-col items-center gap-1.5">
                    <span className="font-mono text-[10px] text-slate-400">{day.totalRuns}</span>
                    <div className="flex h-36 w-full items-end rounded-lg bg-[#0b0e16] p-1">
                      <div
                        className="w-full rounded-md bg-gradient-to-t from-violet-600 to-blue-400 transition-all"
                        style={{ height: `${heightPct}%` }}
                        title={`${day.date}: ${day.totalRuns} runs (est. ${formatCurrency(day.estimatedCostUsd)})`}
                      />
                    </div>
                    <span className="font-mono text-[9px] text-slate-500">
                      {day.date.slice(5)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {/* Breakdown by Model */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <h2 className="text-base font-semibold text-white">Usage Breakdown by Model</h2>
          <Badge tone="neutral">Estimates vs Confirmed Billing</Badge>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-[#0b0e16] text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-5 py-3">Model</th>
                <th className="px-4 py-3">Runs</th>
                <th className="px-4 py-3">Succeeded</th>
                <th className="px-4 py-3">Failed</th>
                <th className="px-4 py-3">Estimated Cost</th>
                <th className="px-5 py-3">Confirmed Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {!usage || usage.byModel.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                    No model usage recorded yet.
                  </td>
                </tr>
              ) : (
                usage.byModel.map((row) => (
                  <tr key={row.modelIdentifier} className="hover:bg-white/[0.02]">
                    <td className="px-5 py-3">
                      <p className="font-medium text-slate-100">{row.modelDisplayName}</p>
                      <p className="font-mono text-[10px] text-slate-500">{row.modelIdentifier}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-200">{row.totalRuns}</td>
                    <td className="px-4 py-3 font-mono text-emerald-400">{row.succeededRuns}</td>
                    <td className="px-4 py-3 font-mono text-rose-400">{row.failedRuns}</td>
                    <td className="px-4 py-3 font-mono text-violet-300">
                      {row.estimatedCostUsd > 0 ? formatCurrency(row.estimatedCostUsd) : 'Unlisted'}
                    </td>
                    <td className="px-5 py-3 font-mono text-slate-400">
                      {row.confirmedCostUsd > 0 ? formatCurrency(row.confirmedCostUsd) : 'N/A'}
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
