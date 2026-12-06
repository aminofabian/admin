'use client';

import { useEffect, useState } from 'react';
import { Ticket } from 'lucide-react';
import { Button, Switch } from '@/components/ui';
import type {
  DrawType,
  DrawTypeStatus,
  LuckyDrawCompanySettings,
  PrizeMode,
} from '@/types/lucky-draw';
import { MANUAL_DRAW_BLOCK_COPY } from '@/types/lucky-draw';

const THEME = {
  weekly: {
    name: 'Weekly',
    metal: 'Silver',
    every: 'Draws every 7 days',
    wash: 'bg-gradient-to-br from-slate-100 via-white to-white dark:from-slate-800/70 dark:via-gray-800 dark:to-gray-800',
    rule: 'bg-slate-300 dark:bg-slate-500',
    chip: 'bg-white/80 text-slate-700 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:ring-slate-600',
    icon: 'bg-white text-slate-600 shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-600',
  },
  monthly: {
    name: 'Monthly',
    metal: 'Gold',
    every: 'Draws every 30 days',
    wash: 'bg-gradient-to-br from-amber-50 via-white to-white dark:from-amber-950/40 dark:via-gray-800 dark:to-gray-800',
    rule: 'bg-amber-300 dark:bg-amber-500',
    chip: 'bg-white/80 text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-100 dark:ring-amber-800',
    icon: 'bg-white text-amber-700 shadow-sm ring-1 ring-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:ring-amber-800',
  },
} as const;

const fieldClass =
  'h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-sm tabular-nums text-gray-900 outline-none transition-shadow focus:border-gray-400 focus:ring-2 focus:ring-gray-900/10 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100 dark:focus:border-gray-400 dark:focus:ring-white/10';

function money(raw: string | number) {
  const value = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(value)) return '—';
  const digits = Number.isInteger(value) ? 0 : 2;
  return value.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function formatWhen(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function timeLeft(iso: string) {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return { primary: 'No close time', secondary: '' };
  const ms = at - Date.now();
  if (ms <= 0) return { primary: 'Closing now', secondary: formatWhen(iso) };
  const minutes = Math.floor(ms / 60000);
  const days = Math.floor(minutes / (60 * 24));
  const hours = Math.floor((minutes % (60 * 24)) / 60);
  const mins = minutes % 60;
  const primary = days > 0 ? `${days}d ${hours}h left` : hours > 0 ? `${hours}h ${mins}m left` : `${mins}m left`;
  return { primary, secondary: formatWhen(iso) };
}

function placeLabel(index: number) {
  const n = index + 1;
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

function prizeStory(mode: PrizeMode, total: string, winners: number, amounts: string[]) {
  if (mode === 'individual') {
    const top = Number(amounts[0] || 0);
    if (!top) return { figure: 'No prize', caption: 'Set each place below' };
    return {
      figure: money(amounts[0]),
      caption: winners === 1 ? '1st place' : `1st of ${winners} places`,
    };
  }
  const pool = Number(total);
  if (!pool) return { figure: 'No prize', caption: 'Add a prize pool below' };
  if (winners <= 1) return { figure: money(total), caption: 'One winner takes it' };
  return {
    figure: money(pool / winners),
    caption: `Each of ${winners} · ${money(total)} pool`,
  };
}

type DrawKey = {
  enabled: 'weekly_enabled' | 'monthly_enabled';
  winners: 'weekly_winner_count' | 'monthly_winner_count';
  mode: 'weekly_prize_mode' | 'monthly_prize_mode';
  total: 'weekly_prize_total' | 'monthly_prize_total';
  amounts: 'weekly_prize_amounts' | 'monthly_prize_amounts';
  threshold: 'weekly_purchase_threshold' | 'monthly_purchase_threshold';
  tickets: 'weekly_tickets_per_threshold' | 'monthly_tickets_per_threshold';
};

function keysFor(drawType: DrawType): DrawKey {
  if (drawType === 'weekly') {
    return {
      enabled: 'weekly_enabled',
      winners: 'weekly_winner_count',
      mode: 'weekly_prize_mode',
      total: 'weekly_prize_total',
      amounts: 'weekly_prize_amounts',
      threshold: 'weekly_purchase_threshold',
      tickets: 'weekly_tickets_per_threshold',
    };
  }
  return {
    enabled: 'monthly_enabled',
    winners: 'monthly_winner_count',
    mode: 'monthly_prize_mode',
    total: 'monthly_prize_total',
    amounts: 'monthly_prize_amounts',
    threshold: 'monthly_purchase_threshold',
    tickets: 'monthly_tickets_per_threshold',
  };
}

function Gate({ label, have, need }: { label: string; have: number; need: number }) {
  const met = have >= need;
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="flex items-center gap-2 text-gray-600 dark:text-gray-300">
        <span className={`h-1.5 w-1.5 rounded-full ${met ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-gray-600'}`} />
        {label}
      </span>
      <span className={`tabular-nums ${met ? 'text-emerald-700 dark:text-emerald-300' : 'text-gray-900 dark:text-gray-100'}`}>
        {have.toLocaleString()}
        <span className="font-normal text-gray-400"> / {need.toLocaleString()}</span>
      </span>
    </div>
  );
}

export function LuckyDrawDesk({
  drawType,
  cycleStatus,
  live,
  draft,
  saving,
  showRun,
  running,
  onRun,
  onChange,
}: {
  drawType: DrawType;
  cycleStatus: DrawTypeStatus | undefined;
  live: LuckyDrawCompanySettings | null;
  draft: LuckyDrawCompanySettings | null;
  saving: boolean;
  showRun: boolean;
  running: boolean;
  onRun: () => void;
  onChange: (next: LuckyDrawCompanySettings) => void;
}) {
  const theme = THEME[drawType];
  const keys = keysFor(drawType);
  const source = draft ?? live;
  const enabled = source ? Boolean(source[keys.enabled]) : true;
  const cycle = cycleStatus?.cycle ?? null;
  const manual = cycleStatus?.manual_draw;
  const [, setTick] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, []);

  const winners = source ? Number(source[keys.winners]) || 1 : 1;
  const mode = (source ? source[keys.mode] : 'equal') as PrizeMode;
  const total = source ? String(source[keys.total] ?? '') : '';
  const amounts = source ? (source[keys.amounts] as string[]) : [];
  const story = prizeStory(mode, total, winners, amounts);
  const left = cycle ? timeLeft(cycle.scheduled_draw_at) : null;
  const spend = source ? String(source[keys.threshold] ?? '') : '0';
  const awarded = source ? Number(source[keys.tickets]) || 0 : 0;
  const purchasesEarn = Number(spend) > 0 && awarded > 0;

  const patch = (partial: Partial<LuckyDrawCompanySettings>) => {
    if (!draft) return;
    onChange({ ...draft, ...partial });
  };

  const extraReasons = (manual?.block_reasons ?? []).filter(
    (code) => code !== 'min_tickets_not_met' && code !== 'min_players_not_met',
  );

  return (
    <article className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800">
      <div className={`h-1 ${theme.rule}`} />
      <div className={`${theme.wash} px-4 py-4 sm:px-5`}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${theme.icon}`}>
              <Ticket className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-gray-900 dark:text-gray-50">{theme.name}</h2>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${theme.chip}`}>{theme.metal}</span>
              </div>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{theme.every}</p>
            </div>
          </div>
          {draft && (
            <Switch
              checked={enabled}
              disabled={saving}
              onChange={(value) => patch({ [keys.enabled]: value })}
              tone="emerald"
              aria-label={`${theme.name} draw`}
            />
          )}
        </div>

        <div className="mt-5 flex items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-wide text-gray-400">Prize</p>
            <p className={`mt-1 text-3xl font-semibold tracking-tight tabular-nums ${story.figure === 'No prize' ? 'text-gray-400' : 'text-gray-900 dark:text-gray-50'}`}>
              {story.figure}
            </p>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              {enabled ? story.caption : 'Off. Players are not entered until you turn this on.'}
            </p>
          </div>
          {enabled && left && (
            <div className="shrink-0 text-right">
              <p className="text-sm font-semibold tabular-nums text-gray-900 dark:text-gray-50">{left.primary}</p>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{left.secondary}</p>
            </div>
          )}
        </div>

        {enabled && cycle && (
          <dl className="mt-4 grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-white/80 px-3 py-2.5 ring-1 ring-black/5 dark:bg-gray-900/40 dark:ring-white/10">
              <dt className="text-[11px] font-medium uppercase tracking-wide text-gray-400">In the draw</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums text-gray-900 dark:text-gray-50">
                {cycle.ticket_count.toLocaleString()}
                <span className="ml-1 text-xs font-medium text-gray-400">tickets</span>
              </dd>
            </div>
            <div className="rounded-xl bg-white/80 px-3 py-2.5 ring-1 ring-black/5 dark:bg-gray-900/40 dark:ring-white/10">
              <dt className="text-[11px] font-medium uppercase tracking-wide text-gray-400">Players</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums text-gray-900 dark:text-gray-50">
                {cycle.player_count.toLocaleString()}
              </dd>
            </div>
          </dl>
        )}
        {enabled && !cycle && (
          <p className="mt-4 text-sm text-gray-500 dark:text-gray-400">No draw is open yet.</p>
        )}
      </div>

      {enabled && cycle && manual && showRun && (
        <div className="space-y-3 border-t border-gray-100 px-4 py-4 sm:px-5 dark:border-gray-700/80">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-gray-900 dark:text-gray-100">Run early</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {manual.eligible ? 'Both gates are met.' : 'Both gates have to be met first.'}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant={manual.eligible ? 'primary' : 'secondary'}
              disabled={!manual.eligible || running}
              onClick={onRun}
            >
              {running ? 'Running…' : 'Run now'}
            </Button>
          </div>
          <div className="space-y-1.5">
            <Gate label="Tickets" have={manual.ticket_count} need={manual.min_tickets} />
            <Gate label="Players" have={manual.player_count} need={manual.min_players} />
          </div>
          {extraReasons.length > 0 && (
            <ul className="space-y-1 text-xs text-amber-700 dark:text-amber-300">
              {extraReasons.map((code) => (
                <li key={code}>{MANUAL_DRAW_BLOCK_COPY[code] ?? code}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {draft && (
        <div className="space-y-4 border-t border-gray-100 bg-gray-50/70 px-4 py-4 sm:px-5 dark:border-gray-700/80 dark:bg-gray-900/30">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Edit</p>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">Winners</span>
              <input
                type="number"
                min={1}
                disabled={saving}
                value={winners}
                className={`${fieldClass} w-full`}
                onChange={(event) => {
                  const n = Math.max(1, Number(event.target.value) || 1);
                  const next = [...amounts];
                  while (next.length < n) next.push('');
                  patch({ [keys.winners]: n, [keys.amounts]: next.slice(0, n) });
                }}
              />
            </label>
            <div>
              <span className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">Split</span>
              <div className="flex h-9 rounded-lg border border-gray-200 bg-white p-0.5 dark:border-gray-600 dark:bg-gray-900">
                {(['equal', 'individual'] as const).map((option) => {
                  const selected = mode === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      disabled={saving}
                      onClick={() => patch({ [keys.mode]: option })}
                      className={`flex-1 rounded-md px-2 text-xs font-medium disabled:opacity-50 ${
                        selected
                          ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900'
                          : 'text-gray-600 dark:text-gray-300'
                      }`}
                    >
                      {option === 'equal' ? 'Equal' : 'By place'}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {mode === 'equal' ? (
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">Prize pool</span>
              <input
                inputMode="decimal"
                disabled={saving}
                value={total}
                className={`${fieldClass} w-full`}
                onChange={(event) => patch({ [keys.total]: event.target.value })}
              />
            </label>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {Array.from({ length: winners }, (_, index) => (
                <label key={`${drawType}-place-${index}`} className="block">
                  <span className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">{placeLabel(index)}</span>
                  <input
                    inputMode="decimal"
                    disabled={saving}
                    value={amounts[index] ?? ''}
                    aria-label={`${placeLabel(index)} place prize`}
                    className={`${fieldClass} w-full`}
                    onChange={(event) => {
                      const next = [...amounts];
                      next[index] = event.target.value;
                      patch({ [keys.amounts]: next });
                    }}
                  />
                </label>
              ))}
            </div>
          )}

          <div className="rounded-xl bg-white px-3 py-3 ring-1 ring-gray-200 dark:bg-gray-800 dark:ring-gray-700">
            <p className="text-xs font-medium text-gray-700 dark:text-gray-200">Tickets from a purchase</p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
              <span>Spend</span>
              <input
                inputMode="decimal"
                disabled={saving}
                value={spend}
                aria-label={`${theme.metal} purchase amount`}
                className={`${fieldClass} w-24`}
                onChange={(event) => patch({ [keys.threshold]: event.target.value })}
              />
              <span>awards</span>
              <input
                type="number"
                min={0}
                disabled={saving}
                value={awarded}
                aria-label={`${theme.metal} tickets awarded`}
                className={`${fieldClass} w-16`}
                onChange={(event) => patch({ [keys.tickets]: Math.max(0, Number(event.target.value) || 0) })}
              />
              <span>{theme.metal} {awarded === 1 ? 'ticket' : 'tickets'}</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
              {purchasesEarn
                ? `A ${money(spend)} purchase adds ${awarded} ${theme.metal} ${awarded === 1 ? 'ticket' : 'tickets'}. Prize Wheel spins can award them too.`
                : `Purchases do not earn ${theme.metal} tickets. They come from the Prize Wheel.`}
            </p>
          </div>
        </div>
      )}
    </article>
  );
}
