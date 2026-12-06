'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { History } from 'lucide-react';
import { useAuth } from '@/providers/auth-provider';
import {
  USER_ROLES,
  canEditLuckyDrawConfig,
  canOperateLuckyDraw,
} from '@/lib/constants/roles';
import { useLuckyDrawStore } from '@/stores';
import { Button, Switch, useToast } from '@/components/ui';
import { LoadingState, ErrorState } from '@/components/features';
import { LuckyDrawCompanyPicker } from '@/components/dashboard/settings/lucky-draw-company-picker';
import { LuckyDrawDesk } from '@/components/dashboard/settings/lucky-draw-desk';
import { luckyDrawErrorMessage } from '@/lib/lucky-draw/normalize';
import type { DrawType, LuckyDrawCompanySettings } from '@/types/lucky-draw';

const STATUS_POLL_MS = 45_000;

export default function LuckyDrawSettingsPage() {
  const router = useRouter();
  const { user, isLoading: isAuthLoading } = useAuth();
  const { addToast } = useToast();
  const {
    settings,
    status,
    isLoading,
    error,
    companyId,
    setCompanyId,
    fetchStatus,
    saveSettings,
    runDraw,
  } = useLuckyDrawStore();

  const [draft, setDraft] = useState<LuckyDrawCompanySettings | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [runningType, setRunningType] = useState<DrawType | null>(null);
  const synced = useRef('');

  const canEdit = canEditLuckyDrawConfig(user?.role);
  const canOperate = canOperateLuckyDraw(user?.role);
  const isSuperadmin = user?.role === USER_ROLES.SUPERADMIN;
  const needsCompany = isSuperadmin && companyId == null;
  const dirty = Boolean(draft && settings && JSON.stringify(draft) !== JSON.stringify(settings));

  useEffect(() => {
    if (!user?.role) return;
    if (!canOperate) {
      router.push('/dashboard/settings');
    }
  }, [user?.role, canOperate, router]);

  useEffect(() => {
    if (!canOperate || needsCompany) return;
    void fetchStatus();
    const timer = setInterval(() => void fetchStatus(), STATUS_POLL_MS);
    return () => clearInterval(timer);
  }, [canOperate, needsCompany, fetchStatus]);

  useEffect(() => {
    if (!settings) {
      synced.current = '';
      setDraft(null);
      return;
    }
    const incoming = JSON.stringify(settings);
    setDraft((current) => {
      if (current && JSON.stringify(current) !== synced.current) return current;
      synced.current = incoming;
      return incoming === JSON.stringify(current) ? current : settings;
    });
  }, [settings]);

  const handleSaveConfig = async () => {
    if (!draft) return;
    if (
      draft.weekly_prize_mode === 'individual' &&
      draft.weekly_prize_amounts.length !== draft.weekly_winner_count
    ) {
      addToast({
        type: 'error',
        title: 'Invalid prize amounts',
        description: 'Weekly individual amounts must match winner count',
      });
      return;
    }
    if (
      draft.monthly_prize_mode === 'individual' &&
      draft.monthly_prize_amounts.length !== draft.monthly_winner_count
    ) {
      addToast({
        type: 'error',
        title: 'Invalid prize amounts',
        description: 'Monthly individual amounts must match winner count',
      });
      return;
    }
    setSavingConfig(true);
    try {
      await saveSettings(draft);
      const saved = useLuckyDrawStore.getState().settings;
      if (saved) {
        synced.current = JSON.stringify(saved);
        setDraft(saved);
      }
      addToast({ type: 'success', title: 'Lucky draw settings saved' });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Save failed',
        description: luckyDrawErrorMessage(err, 'Could not save'),
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleRun = async (drawType: DrawType) => {
    setRunningType(drawType);
    try {
      await runDraw(drawType);
      addToast({
        type: 'success',
        title: 'Manual draw completed',
        description: `Next ${drawType} cycle scheduled from now (+${drawType === 'weekly' ? '7' : '30'} days).`,
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Draw blocked',
        description: luckyDrawErrorMessage(err, 'Could not run draw'),
      });
      void fetchStatus();
    } finally {
      setRunningType(null);
    }
  };

  if (isAuthLoading) return <LoadingState />;
  if (!canOperate) return null;

  const earlyEnabled = status?.global.early_draw_enabled !== false;
  const linkClass =
    'inline-flex h-10 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-sm font-medium text-gray-950 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700';

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-28 lg:pb-16">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-xl">
          <h1 className="text-2xl font-semibold tracking-tight text-gray-950 dark:text-gray-50">Lucky Draw</h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Weekly is Silver. Monthly is Gold.
          </p>
        </div>
        <nav className="flex items-center gap-2">
          {isSuperadmin && (
            <Link href="/dashboard/settings/lucky-draw-thresholds" className={linkClass}>
              Thresholds
            </Link>
          )}
          <Link href="/dashboard/settings/lucky-draw/history" className={linkClass}>
            <History className="h-4 w-4" aria-hidden />
            History
          </Link>
        </nav>
      </header>

      {isSuperadmin && <LuckyDrawCompanyPicker value={companyId} onChange={setCompanyId} />}

      {needsCompany && (
        <p className="text-sm text-gray-500 dark:text-gray-400">Choose a company to see its draws.</p>
      )}

      {!needsCompany && isLoading && !status && <LoadingState />}

      {!needsCompany && error && !status && <ErrorState message={error} onRetry={fetchStatus} />}

      {!needsCompany && status && (
        <>
          <div className="grid items-stretch gap-4 lg:grid-cols-2">
            {(['weekly', 'monthly'] as const).map((drawType) => (
              <LuckyDrawDesk
                key={drawType}
                drawType={drawType}
                cycleStatus={status[drawType]}
                live={status.settings}
                draft={canEdit ? draft : null}
                saving={savingConfig}
                showRun={earlyEnabled}
                running={runningType === drawType}
                onRun={() => void handleRun(drawType)}
                onChange={setDraft}
              />
            ))}
          </div>

          {canEdit && draft && (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-gray-200 bg-white px-5 py-4 dark:border-gray-700 dark:bg-gray-800">
              <div className="flex min-w-0 items-center gap-3">
                <Switch
                  checked={draft.prize_auto_credit}
                  disabled={savingConfig}
                  onChange={(prize_auto_credit) => setDraft({ ...draft, prize_auto_credit })}
                  tone="emerald"
                  aria-label="Auto-credit prizes"
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 dark:text-gray-100">Auto-credit prizes</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {draft.prize_auto_credit
                      ? 'Winners are paid when the draw finishes.'
                      : 'Pay each winner yourself from History.'}
                  </p>
                </div>
              </div>
              {dirty || savingConfig ? (
                <Button type="button" size="sm" disabled={savingConfig} onClick={() => void handleSaveConfig()}>
                  {savingConfig ? 'Saving…' : 'Save changes'}
                </Button>
              ) : (
                <p className="text-sm text-gray-400">Saved</p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
