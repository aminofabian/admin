'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { Minus, Plus, Ticket, X } from 'lucide-react';
import { Button, Switch } from '@/components/ui';
import type {
  DrawType,
  DrawTypeStatus,
  LuckyDrawCompanySettings,
  PrizeMode,
} from '@/types/lucky-draw';
import { MANUAL_DRAW_BLOCK_COPY } from '@/types/lucky-draw';

const MAX_WINNERS = 20;

const THEME = {
  weekly: {
    name: 'Weekly',
    metal: 'Silver',
    every: 'Every 7 days',
    mark: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-200',
    metalClass: 'text-gray-500 dark:text-gray-400',
  },
  monthly: {
    name: 'Monthly',
    metal: 'Gold',
    every: 'Every 30 days',
    mark: 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200',
    metalClass: 'text-amber-800/80 dark:text-amber-200/80',
  },
} as const;

const fieldClass =
  'h-9 rounded-lg border border-gray-200 bg-white px-3 text-sm tabular-nums text-gray-900 outline-none transition-colors placeholder:text-gray-300 focus:border-gray-400 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100 dark:focus:border-gray-500';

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
    if (!top) return { figure: 'No prize', caption: 'Set each place in Edit' };
    return {
      figure: money(amounts[0]),
      caption: winners === 1 ? '1st place' : `1st of ${winners} places`,
    };
  }
  const pool = Number(total);
  if (!pool) return { figure: 'No prize', caption: 'Add a prize pool in Edit' };
  if (winners <= 1) return { figure: money(total), caption: 'One winner takes it' };
  return {
    figure: money(pool / winners),
    caption: `Each of ${winners} · ${money(total)} pool`,
  };
}

function editSummary(mode: PrizeMode, total: string, winners: number, amounts: string[]) {
  if (mode === 'equal') {
    const pool = Number(total);
    const title = winners === 1 ? '1 winner' : `${winners} winners`;
    if (!pool) return { title, detail: 'Equal split · no pool yet' };
    if (winners <= 1) return { title, detail: `${money(total)} for the winner` };
    return { title, detail: `${money(pool / winners)} each · ${money(total)} pool` };
  }
  const places = amounts.slice(0, winners).map((amount, index) => {
    const value = Number(amount);
    return `${placeLabel(index)} ${value ? money(amount) : '—'}`;
  });
  const shown = places.slice(0, 3).join('  ·  ');
  const more = winners > 3 ? `  ·  +${winners - 3}` : '';
  return {
    title: winners === 1 ? '1 place' : `${winners} places`,
    detail: `${shown || 'Set each place'}${more}`,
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
  const pct = Math.min(100, Math.round((have / Math.max(1, need)) * 100));
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-gray-500 dark:text-gray-400">{label}</span>
        <span className={`tabular-nums ${met ? 'text-emerald-700 dark:text-emerald-300' : 'text-gray-900 dark:text-gray-100'}`}>
          {have.toLocaleString()}
          <span className="text-gray-400"> / {need.toLocaleString()}</span>
        </span>
      </div>
      <div className="mt-1.5 h-px bg-gray-100 dark:bg-gray-700">
        <div className={`h-px ${met ? 'bg-emerald-500' : 'bg-gray-400 dark:bg-gray-500'}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function Stepper({
  value,
  disabled,
  onChange,
}: {
  value: number;
  disabled: boolean;
  onChange: (next: number) => void;
}) {
  const buttonClass =
    'flex h-8 w-8 items-center justify-center rounded-full border border-gray-200 text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800';
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        className={buttonClass}
        aria-label="Fewer winners"
        disabled={disabled || value <= 1}
        onClick={() => onChange(value - 1)}
      >
        <Minus className="h-3.5 w-3.5" strokeWidth={1.75} />
      </button>
      <span className="w-6 text-center text-sm font-semibold tabular-nums text-gray-950 dark:text-gray-50">{value}</span>
      <button
        type="button"
        className={buttonClass}
        aria-label="More winners"
        disabled={disabled || value >= MAX_WINNERS}
        onClick={() => onChange(value + 1)}
      >
        <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
      </button>
    </div>
  );
}

function PrizeDrawer({
  open,
  titleId,
  theme,
  winners,
  mode,
  total,
  amounts,
  spend,
  awarded,
  saving,
  onClose,
  onWinners,
  onMode,
  onTotal,
  onAmount,
  onSpend,
  onAwarded,
}: {
  open: boolean;
  titleId: string;
  theme: (typeof THEME)[DrawType];
  winners: number;
  mode: PrizeMode;
  total: string;
  amounts: string[];
  spend: string;
  awarded: number;
  saving: boolean;
  onClose: () => void;
  onWinners: (count: number) => void;
  onMode: (mode: PrizeMode) => void;
  onTotal: (value: string) => void;
  onAmount: (index: number, value: string) => void;
  onSpend: (value: string) => void;
  onAwarded: (value: number) => void;
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!mounted || !open) return null;

  const pool = Number(total);
  const purchasesEarn = Number(spend) > 0 && awarded > 0;
  const preview =
    mode === 'equal'
      ? !pool
        ? 'Add a pool and it is shared across every winner.'
        : winners <= 1
          ? `${money(total)} goes to the one winner.`
          : `Each of ${winners} winners receives ${money(pool / winners)}.`
      : winners <= 1
        ? 'Set what 1st place receives.'
        : `Set a different amount for each of the ${winners} places.`;

  return createPortal(
    <div className="fixed inset-0 z-[80]">
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-gray-950/25"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="animate-prize-drawer-in absolute inset-y-0 right-0 flex w-full max-w-md flex-col border-l border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900"
      >
        <div className="flex items-start justify-between gap-4 border-b border-gray-100 px-5 py-5 dark:border-gray-800">
          <div>
            <p className={`text-xs ${theme.metalClass}`}>{theme.metal}</p>
            <h2 id={titleId} className="mt-1 text-lg font-semibold tracking-tight text-gray-950 dark:text-gray-50">
              {theme.name} winners
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-gray-800 dark:hover:text-gray-100"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex-1 space-y-8 overflow-y-auto px-5 py-6">
          <p className="text-sm leading-relaxed text-gray-500 dark:text-gray-400">{preview}</p>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-gray-950 dark:text-gray-50">How many win</p>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                {winners === 1 ? 'A single place' : `${winners} places`}
              </p>
            </div>
            <Stepper value={winners} disabled={saving} onChange={onWinners} />
          </div>

          <fieldset className="divide-y divide-gray-100 border-0 p-0 dark:divide-gray-800">
            <legend className="mb-1 text-sm font-medium text-gray-950 dark:text-gray-50">How the prize is split</legend>
            {([
              ['equal', 'Equal', 'One pool, divided across every winner.'],
              ['individual', 'By place', 'A different amount for 1st, 2nd, and the rest.'],
            ] as const).map(([option, label, detail]) => {
              const selected = mode === option;
              return (
                <button
                  key={option}
                  type="button"
                  disabled={saving}
                  onClick={() => onMode(option)}
                  className="flex w-full items-start gap-3 py-3 text-left disabled:opacity-50"
                >
                  <span
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                      selected
                        ? 'border-gray-950 dark:border-gray-100'
                        : 'border-gray-300 dark:border-gray-600'
                    }`}
                    aria-hidden
                  >
                    {selected && <span className="h-1.5 w-1.5 rounded-full bg-gray-950 dark:bg-gray-100" />}
                  </span>
                  <span>
                    <span className="block text-sm text-gray-950 dark:text-gray-50">{label}</span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-gray-500 dark:text-gray-400">{detail}</span>
                  </span>
                </button>
              );
            })}
          </fieldset>

          {mode === 'equal' ? (
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-gray-950 dark:text-gray-50">Prize pool</span>
              <input
                inputMode="decimal"
                disabled={saving}
                value={total}
                className={`${fieldClass} w-full`}
                onChange={(event) => onTotal(event.target.value)}
              />
            </label>
          ) : (
            <div>
              <p className="text-sm font-medium text-gray-950 dark:text-gray-50">Each place</p>
              <div className="mt-2 divide-y divide-gray-100 dark:divide-gray-800">
                {Array.from({ length: winners }, (_, index) => (
                  <label key={`place-${index}`} className="flex items-center gap-3 py-2.5">
                    <span className="w-8 shrink-0 text-xs tabular-nums text-gray-400">{placeLabel(index)}</span>
                    <input
                      inputMode="decimal"
                      disabled={saving}
                      value={amounts[index] ?? ''}
                      aria-label={`${placeLabel(index)} place prize`}
                      placeholder="0"
                      className={`${fieldClass} min-w-0 flex-1`}
                      onChange={(event) => onAmount(index, event.target.value)}
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          <div>
            <p className="text-sm font-medium text-gray-950 dark:text-gray-50">Tickets from a purchase</p>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
              <span>Spend</span>
              <input
                inputMode="decimal"
                disabled={saving}
                value={spend}
                aria-label={`${theme.metal} purchase amount`}
                className={`${fieldClass} w-24`}
                onChange={(event) => onSpend(event.target.value)}
              />
              <span>awards</span>
              <input
                type="number"
                min={0}
                disabled={saving}
                value={awarded}
                aria-label={`${theme.metal} tickets awarded`}
                className={`${fieldClass} w-16`}
                onChange={(event) => onAwarded(Math.max(0, Number(event.target.value) || 0))}
              />
              <span>{theme.metal.toLowerCase()} {awarded === 1 ? 'ticket' : 'tickets'}</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
              {purchasesEarn
                ? `A ${money(spend)} purchase adds ${awarded} ${theme.metal.toLowerCase()} ${awarded === 1 ? 'ticket' : 'tickets'}. Prize Wheel spins can award them too.`
                : `Purchases do not earn ${theme.metal.toLowerCase()} tickets. They come from the Prize Wheel.`}
            </p>
          </div>
        </div>

        <div className="border-t border-gray-100 px-5 py-4 dark:border-gray-800">
          <Button type="button" className="w-full" onClick={onClose}>
            Done
          </Button>
          <p className="mt-2 text-center text-xs text-gray-400">Use Save changes on the page to keep this.</p>
        </div>
      </div>
    </div>,
    document.body,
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
  const titleId = useId();
  const [editing, setEditing] = useState(false);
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
  const summary = editSummary(mode, total, winners, amounts);
  const left = cycle ? timeLeft(cycle.scheduled_draw_at) : null;
  const spend = source ? String(source[keys.threshold] ?? '') : '0';
  const awarded = source ? Number(source[keys.tickets]) || 0 : 0;

  const closeEditor = useCallback(() => setEditing(false), []);

  const patch = (partial: Partial<LuckyDrawCompanySettings>) => {
    if (!draft) return;
    onChange({ ...draft, ...partial });
  };

  const setWinnerCount = (count: number) => {
    const n = Math.min(MAX_WINNERS, Math.max(1, count));
    const next = [...amounts];
    while (next.length < n) next.push('');
    patch({ [keys.winners]: n, [keys.amounts]: next.slice(0, n) });
  };

  const extraReasons = (manual?.block_reasons ?? []).filter(
    (code) => code !== 'min_tickets_not_met' && code !== 'min_players_not_met',
  );

  return (
    <article className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
      <div className="px-5 pb-5 pt-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${theme.mark}`}>
              <Ticket className="h-4 w-4" strokeWidth={1.75} aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold tracking-tight text-gray-950 dark:text-gray-50">{theme.name}</h2>
              <p className={`mt-0.5 text-xs ${theme.metalClass}`}>
                {theme.metal}
                <span className="text-gray-400"> · {theme.every}</span>
              </p>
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

        <div className="mt-6 flex items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-gray-500 dark:text-gray-400">Prize</p>
            <p className={`mt-1 text-3xl font-semibold leading-none tracking-tight tabular-nums ${story.figure === 'No prize' ? 'text-gray-300 dark:text-gray-600' : 'text-gray-950 dark:text-gray-50'}`}>
              {story.figure}
            </p>
            <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
              {enabled ? story.caption : 'Off. Players are not entered until you turn this on.'}
            </p>
          </div>
          {enabled && left && (
            <div className="shrink-0 text-right">
              <p className="text-sm font-medium tabular-nums text-gray-950 dark:text-gray-50">{left.primary}</p>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{left.secondary}</p>
            </div>
          )}
        </div>

        {enabled && cycle && (
          <div className="mt-6 flex gap-8">
            <div>
              <p className="text-xs text-gray-500 dark:text-gray-400">Tickets</p>
              <p className="mt-1 text-lg font-semibold tabular-nums tracking-tight text-gray-950 dark:text-gray-50">
                {cycle.ticket_count.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-xs text-gray-500 dark:text-gray-400">Players</p>
              <p className="mt-1 text-lg font-semibold tabular-nums tracking-tight text-gray-950 dark:text-gray-50">
                {cycle.player_count.toLocaleString()}
              </p>
            </div>
          </div>
        )}
        {enabled && !cycle && (
          <p className="mt-5 text-sm text-gray-500 dark:text-gray-400">No draw is open yet.</p>
        )}
      </div>

      {enabled && cycle && manual && showRun && (
        <div className="space-y-3 border-t border-gray-100 px-5 py-4 dark:border-gray-700/80">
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
          <div className="space-y-3">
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
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="flex w-full items-center justify-between gap-4 border-t border-gray-100 px-5 py-3.5 text-left transition-colors hover:bg-gray-50 dark:border-gray-700/80 dark:hover:bg-gray-700/40"
        >
          <span className="min-w-0">
            <span className="block text-sm text-gray-950 dark:text-gray-50">{summary.title}</span>
            <span className="mt-0.5 block truncate text-xs text-gray-500 dark:text-gray-400">{summary.detail}</span>
          </span>
          <span className="shrink-0 text-sm font-medium text-gray-950 dark:text-gray-50">Edit</span>
        </button>
      )}

      {draft && (
        <PrizeDrawer
          open={editing}
          titleId={titleId}
          theme={theme}
          winners={winners}
          mode={mode}
          total={total}
          amounts={amounts}
          spend={spend}
          awarded={awarded}
          saving={saving}
          onClose={closeEditor}
          onWinners={setWinnerCount}
          onMode={(next) => patch({ [keys.mode]: next })}
          onTotal={(value) => patch({ [keys.total]: value })}
          onAmount={(index, value) => {
            const next = [...amounts];
            next[index] = value;
            patch({ [keys.amounts]: next });
          }}
          onSpend={(value) => patch({ [keys.threshold]: value })}
          onAwarded={(value) => patch({ [keys.tickets]: value })}
        />
      )}
    </article>
  );
}
