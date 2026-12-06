'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/providers/auth-provider';
import { USER_ROLES, canOperateLuckyDraw } from '@/lib/constants/roles';
import { useLuckyDrawStore } from '@/stores';
import { Button, useToast } from '@/components/ui';
import { LoadingState, ErrorState } from '@/components/features';
import { LuckyDrawCompanyPicker } from '@/components/dashboard/settings/lucky-draw-company-picker';
import { luckyDrawErrorMessage } from '@/lib/lucky-draw/normalize';
import type { DrawHistoryEntry, DrawType } from '@/types/lucky-draw';

function formatWhen(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

const TYPE_PILL = {
  weekly: 'bg-slate-100 text-slate-700 dark:bg-slate-700/70 dark:text-slate-200',
  monthly: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200',
} as const;

export default function LuckyDrawHistoryPage() {
  const router = useRouter();
  const { user, isLoading: isAuthLoading } = useAuth();
  const { addToast } = useToast();
  const {
    history,
    historyDetail,
    isLoading,
    error,
    companyId,
    setCompanyId,
    fetchHistory,
    fetchHistoryDetail,
    creditWinner,
  } = useLuckyDrawStore();
  const [drawType, setDrawType] = useState<DrawType | ''>('');
  const [creditingId, setCreditingId] = useState<number | null>(null);
  const canOperate = canOperateLuckyDraw(user?.role);
  const isSuperadmin = user?.role === USER_ROLES.SUPERADMIN;
  const needsCompany = isSuperadmin && companyId == null;

  useEffect(() => {
    if (!user?.role) return;
    if (!canOperate) router.push('/dashboard/settings');
  }, [user?.role, canOperate, router]);

  useEffect(() => {
    if (!canOperate || needsCompany) return;
    void fetchHistory({
      drawType: drawType || undefined,
      limit: 20,
    });
  }, [canOperate, needsCompany, fetchHistory, drawType]);

  const openDetail = (entry: DrawHistoryEntry) => {
    void fetchHistoryDetail(entry.id);
  };

  const handleCredit = async (winnerId: number) => {
    setCreditingId(winnerId);
    try {
      await creditWinner(winnerId);
      addToast({ type: 'success', title: 'Prize credited' });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Credit failed',
        description: luckyDrawErrorMessage(err, 'Could not credit prize'),
      });
    } finally {
      setCreditingId(null);
    }
  };

  if (isAuthLoading) return <LoadingState />;
  if (!canOperate) return null;

  const filters: { value: DrawType | ''; label: string }[] = [
    { value: '', label: 'All' },
    { value: 'weekly', label: 'Weekly' },
    { value: 'monthly', label: 'Monthly' },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-28 lg:pb-16">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-gray-950 dark:text-gray-50">Draw history</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-gray-500 dark:text-gray-400">
            Completed weekly and monthly draws, and prizes still waiting to be credited.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-xl border border-gray-200 bg-gray-50 p-1 dark:border-gray-700 dark:bg-gray-900">
            {filters.map((filter) => {
              const selected = drawType === filter.value;
              return (
                <button
                  key={filter.label}
                  type="button"
                  onClick={() => setDrawType(filter.value)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    selected
                      ? 'bg-white text-gray-950 shadow-sm dark:bg-gray-700 dark:text-white'
                      : 'text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200'
                  }`}
                >
                  {filter.label}
                </button>
              );
            })}
          </div>
          <Link
            href="/dashboard/settings/lucky-draw"
            className="inline-flex items-center rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
          >
            Lucky Draw
          </Link>
        </div>
      </header>

      {isSuperadmin && (
        <LuckyDrawCompanyPicker value={companyId} onChange={setCompanyId} />
      )}

      {needsCompany && (
        <p className="text-sm text-gray-500 dark:text-gray-400">Choose a company to see its draw history.</p>
      )}

      {!needsCompany && isLoading && history.length === 0 && <LoadingState />}

      {!needsCompany && error && history.length === 0 && (
        <ErrorState
          message={error}
          onRetry={() => fetchHistory({ drawType: drawType || undefined, limit: 20 })}
        />
      )}

      {!needsCompany && (history.length > 0 || (!isLoading && !error)) && (
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
        <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left text-[11px] font-medium uppercase tracking-wide text-gray-400 dark:border-gray-700/80">
              <th className="px-4 py-3 font-medium">Completed</th>
              <th className="px-4 py-3 font-medium">Draw</th>
              <th className="px-4 py-3 font-medium">How</th>
              <th className="px-4 py-3 text-right font-medium">Tickets</th>
              <th className="px-4 py-3 text-right font-medium">Players</th>
              <th className="px-4 py-3 text-right font-medium">Winners</th>
              <th className="px-4 py-3 font-medium">Prizes</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {history.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-12 text-center text-sm text-gray-500 dark:text-gray-400">
                  No completed draws yet.
                </td>
              </tr>
            )}
            {history.map((entry) => {
              const ranEarly =
                Boolean(entry.scheduled_draw_at) &&
                Date.parse(entry.scheduled_draw_at!) > Date.parse(entry.completed_at);
              return (
              <tr key={entry.id} className="border-t border-gray-100 dark:border-gray-700/80">
                <td className="whitespace-nowrap px-4 py-3.5 text-gray-900 dark:text-gray-100">
                  {formatWhen(entry.completed_at)}
                </td>
                <td className="px-4 py-3.5">
                  <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${TYPE_PILL[entry.draw_type]}`}>
                    {entry.draw_type}
                  </span>
                </td>
                <td className="px-4 py-3.5 capitalize text-gray-700 dark:text-gray-200">
                  {entry.draw_method}
                  {ranEarly ? (
                    <span className="mt-0.5 block text-xs font-normal normal-case text-amber-700 dark:text-amber-300">
                      Ran early · was {formatWhen(entry.scheduled_draw_at!)}
                    </span>
                  ) : null}
                </td>
                <td className="px-4 py-3.5 text-right tabular-nums text-gray-700 dark:text-gray-200">
                  {entry.ticket_count.toLocaleString()}
                </td>
                <td className="px-4 py-3.5 text-right tabular-nums text-gray-700 dark:text-gray-200">
                  {entry.player_count.toLocaleString()}
                </td>
                <td className="px-4 py-3.5 text-right tabular-nums text-gray-700 dark:text-gray-200">
                  {entry.winners?.length ?? 0}
                </td>
                <td className="px-4 py-3.5 capitalize text-gray-700 dark:text-gray-200">{entry.prize_status ?? '—'}</td>
                <td className="px-4 py-3.5 text-right">
                  <button
                    type="button"
                    className="text-sm font-medium text-primary hover:underline"
                    onClick={() => openDetail(entry)}
                  >
                    Details
                  </button>
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>
      )}

      {historyDetail && (
        <div
          className="fixed inset-0 z-[80] flex justify-end bg-gray-950/25"
          role="presentation"
          onClick={() => useLuckyDrawStore.setState({ historyDetail: null })}
        >
          <div
            className="flex h-full w-full max-w-md flex-col border-l border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900"
            role="dialog"
            aria-labelledby="draw-history-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-4 dark:border-gray-800">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 id="draw-history-title" className="text-base font-semibold capitalize text-gray-900 dark:text-gray-50">
                    {historyDetail.draw_type} draw
                  </h2>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${TYPE_PILL[historyDetail.draw_type]}`}>
                    {historyDetail.draw_type === 'weekly' ? 'Silver' : 'Gold'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                  <span className="capitalize">{historyDetail.draw_method}</span>
                  {' · '}
                  {formatWhen(historyDetail.completed_at)}
                  {historyDetail.scheduled_draw_at &&
                  Date.parse(historyDetail.scheduled_draw_at) > Date.parse(historyDetail.completed_at)
                    ? ` · ran early, was ${formatWhen(historyDetail.scheduled_draw_at)}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                className="rounded-md px-2 py-1 text-sm text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-gray-800 dark:hover:text-gray-100"
                onClick={() => useLuckyDrawStore.setState({ historyDetail: null })}
              >
                Close
              </button>
            </div>

            <dl className="grid grid-cols-2 border-b border-gray-100 dark:border-gray-800">
              <div className="px-5 py-4">
                <dt className="text-[11px] font-medium uppercase tracking-wide text-gray-400">Tickets</dt>
                <dd className="mt-1 text-xl font-semibold tabular-nums text-gray-900 dark:text-gray-50">
                  {historyDetail.ticket_count.toLocaleString()}
                </dd>
              </div>
              <div className="border-l border-gray-100 px-5 py-4 dark:border-gray-800">
                <dt className="text-[11px] font-medium uppercase tracking-wide text-gray-400">Players</dt>
                <dd className="mt-1 text-xl font-semibold tabular-nums text-gray-900 dark:text-gray-50">
                  {historyDetail.player_count.toLocaleString()}
                </dd>
              </div>
            </dl>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Winners</h3>
              {(historyDetail.winners ?? []).length === 0 ? (
                <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">No winners recorded.</p>
              ) : (
                <ul className="mt-3 divide-y divide-gray-100 dark:divide-gray-800">
                  {(historyDetail.winners ?? []).map((w) => (
                    <li key={w.id} className="flex items-center gap-3 py-3">
                      <span className="w-8 shrink-0 text-sm tabular-nums text-gray-400">{w.position}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">{w.player_username}</p>
                        <p className="mt-0.5 text-xs capitalize text-gray-500 dark:text-gray-400">{w.prize_status}</p>
                      </div>
                      <p className="shrink-0 text-sm font-semibold tabular-nums text-gray-900 dark:text-gray-50">
                        ${w.prize_amount}
                      </p>
                      {w.prize_status === 'pending' && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={creditingId === w.id}
                          onClick={() => void handleCredit(w.id)}
                        >
                          {creditingId === w.id ? '…' : 'Credit'}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
