'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/providers/auth-provider';
import { canEditLuckyDrawManualThresholds } from '@/lib/constants/roles';
import { useLuckyDrawStore } from '@/stores';
import { Button, Switch, useToast } from '@/components/ui';
import { Input } from '@/components/ui/input';
import { LoadingState, ErrorState } from '@/components/features';
import type { LuckyDrawGlobalSettings } from '@/types/lucky-draw';

export default function LuckyDrawThresholdsPage() {
  const router = useRouter();
  const { user, isLoading: isAuthLoading } = useAuth();
  const { addToast } = useToast();
  const { global, isLoading, error, fetchGlobalSettings, saveGlobalSettings } =
    useLuckyDrawStore();
  const [draft, setDraft] = useState<LuckyDrawGlobalSettings | null>(null);
  const [saving, setSaving] = useState(false);

  const canEdit = canEditLuckyDrawManualThresholds(user?.role);

  useEffect(() => {
    if (!user?.role) return;
    if (!canEdit) router.push('/dashboard/settings');
  }, [user?.role, canEdit, router]);

  useEffect(() => {
    if (canEdit) void fetchGlobalSettings();
  }, [canEdit, fetchGlobalSettings]);

  useEffect(() => {
    if (global) setDraft(global);
  }, [global]);

  const handleSave = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await saveGlobalSettings(draft);
      addToast({ type: 'success', title: 'Global lucky draw gates saved' });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Could not save',
      });
    } finally {
      setSaving(false);
    }
  };

  if (isAuthLoading || isLoading) return <LoadingState />;
  if (!canEdit) return null;
  if (error && !draft) {
    return <ErrorState message={error} onRetry={fetchGlobalSettings} />;
  }
  if (!draft) return <LoadingState />;

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-28 lg:pb-16">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-gray-950 dark:text-gray-50">Thresholds</h1>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-gray-500 dark:text-gray-400">
            Gates for running a draw before it is scheduled. They apply to every company.
          </p>
        </div>
        <div className="flex items-center gap-4">
          <Link
            href="/dashboard/settings/lucky-draw"
            className="inline-flex items-center rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
          >
            Lucky Draw
          </Link>
          <Button type="button" size="sm" disabled={saving} onClick={() => void handleSave()}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </header>

      <section className="flex items-center justify-between gap-4 rounded-xl border border-gray-200 bg-white px-5 py-4 dark:border-gray-700 dark:bg-gray-800">
        <div className="min-w-0">
          <h2 className="text-sm font-medium text-gray-900 dark:text-gray-100">Early draws</h2>
          <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
            {draft.early_draw_enabled
              ? 'Companies can run a draw once these minimums are met.'
              : 'Companies wait for the scheduled close. The run button stays hidden.'}
          </p>
        </div>
        <Switch
          checked={draft.early_draw_enabled}
          onChange={(early_draw_enabled) =>
            setDraft((prev) => (prev ? { ...prev, early_draw_enabled } : prev))
          }
          tone="emerald"
          aria-label="Early draws"
        />
      </section>

      <section className="grid items-start gap-4 lg:grid-cols-2">
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
          <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-5 py-4 dark:border-gray-700/80">
            <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-50">Weekly</h3>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-700/70 dark:text-slate-200">
              Silver
            </span>
          </div>
          <div className="grid gap-4 px-5 py-5">
            <Input
              label="Minimum tickets"
              type="number"
              min={0}
              value={draft.weekly_min_tickets}
              className="tabular-nums"
              onChange={(e) =>
                setDraft((prev) =>
                  prev ? { ...prev, weekly_min_tickets: Number(e.target.value) || 0 } : prev,
                )
              }
            />
            <Input
              label="Minimum players"
              type="number"
              min={0}
              value={draft.weekly_min_players}
              className="tabular-nums"
              onChange={(e) =>
                setDraft((prev) =>
                  prev ? { ...prev, weekly_min_players: Number(e.target.value) || 0 } : prev,
                )
              }
            />
          </div>
        </div>
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
          <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-5 py-4 dark:border-gray-700/80">
            <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-50">Monthly</h3>
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
              Gold
            </span>
          </div>
          <div className="grid gap-4 px-5 py-5">
            <Input
              label="Minimum tickets"
              type="number"
              min={0}
              value={draft.monthly_min_tickets}
              className="tabular-nums"
              onChange={(e) =>
                setDraft((prev) =>
                  prev ? { ...prev, monthly_min_tickets: Number(e.target.value) || 0 } : prev,
                )
              }
            />
            <Input
              label="Minimum players"
              type="number"
              min={0}
              value={draft.monthly_min_players}
              className="tabular-nums"
              onChange={(e) =>
                setDraft((prev) =>
                  prev ? { ...prev, monthly_min_players: Number(e.target.value) || 0 } : prev,
                )
              }
            />
          </div>
        </div>
      </section>
    </div>
  );
}
