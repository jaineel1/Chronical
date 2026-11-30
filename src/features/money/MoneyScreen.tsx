import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { useProfile } from '@/data/hooks';
import { profileRepo } from '@/data/repo';
import { SPEND_MAX, cleanAmount, shiftMonth, spendRepo, totalsOf } from '@/data/spendRepo';
import type { Spend } from '@/data/types';
import { useVoiceSession } from '@/features/console/sessionContext';
import { monthKey } from '@/lib/dates';
import { ChevronIcon } from '@/ui/icons';
import { Bar, Button, TextInput, Tile } from '@/ui/primitives';
import { LineForm, type LineValues } from './LineForm';
import { byDayDesc, dayLabel, monthFromPath, monthLabel, rupees } from './lib';
import { useMonthSpends, useRemoveSpend, useToday } from './queries';

/** Lines to start with in the talk; nothing is sent until he picks one or says his own. */
export const TALK_OPENERS = ['I spent ', 'Where did my money go this month?', 'How much is left of my budget?'] as const;

const NAV = 'inline-flex min-h-11 min-w-11 items-center justify-center rounded-full bg-slate-2 text-chalk no-underline hover:bg-line';

/**
 * `/money` and `/money/YYYY-MM`: what went out and came in this month, what is left of the budget,
 * where it went, and every line by day, each fixable in place. Claude does the entering; the form is
 * there for a fix or a line typed by hand.
 */
export function MoneyScreen() {
  const params = useParams();
  const today = useToday();
  const month = monthFromPath(params['*']) ?? monthKey(today);
  const current = monthKey(today);
  useShellBar('Money', monthLabel(month));
  const profile = useProfile();
  const session = useVoiceSession();
  const rows = useMonthSpends(month);
  const { removed, remove, undo } = useRemoveSpend();
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const t = totalsOf(month, rows ?? []);
  const budget = profile?.settings.monthBudget;
  const topCat = t.categories[0]?.amount ?? 0;
  const days = byDayDesc(rows ?? []);
  const canTalk = !!session;
  const prev = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);

  async function saveNew(v: LineValues) {
    await spendRepo.add({ ...v, by: 'you' });
    setAdding(false);
  }

  async function saveEdit(id: string, v: LineValues) {
    await spendRepo.update(id, { ...v, category: v.category ?? '', text: v.text ?? '' });
    setEditing(null);
  }

  return (
    <Page>
      <div className="flex flex-col gap-3 pb-4" data-testid="money-page">
        <Tile tone="bone" data-testid="money-month">
          <div className="flex items-center justify-between gap-3">
            <Link to={`/money/${prev}`} className={NAV} aria-label={`Show ${monthLabel(prev)}`} data-testid="money-prev">
              <ChevronIcon size={18} className="rotate-180" />
            </Link>
            <span className="font-display text-[17px] font-semibold" data-testid="money-month-name">
              {month === current ? 'This month' : monthLabel(month)}
            </span>
            {month < current ? (
              <Link to={next === current ? '/money' : `/money/${next}`} className={NAV} aria-label={`Show ${monthLabel(next)}`} data-testid="money-next">
                <ChevronIcon size={18} />
              </Link>
            ) : (
              <span className="min-w-11" aria-hidden />
            )}
          </div>
          <div className="flex flex-wrap gap-x-8 gap-y-3 pt-2">
            <Figure label="Went out" value={rupees(t.out)} testId="money-out" />
            <Figure label="Came in" value={rupees(t.in)} testId="money-in" />
            {budget ? <Figure label={t.out <= budget ? 'Left of budget' : 'Over budget'} value={rupees(Math.abs(budget - t.out))} testId="money-left" /> : null}
          </div>
          <BudgetLine budget={budget} />
        </Tile>

        {canTalk ? (
          <Tile title="Tell Claude" data-testid="money-talk">
            <p className="m-0 max-w-[60ch] text-ash">Say what you spent or got, with the number, and Claude keeps the line here.</p>
            <div className="pt-1">
              <Button type="button" onClick={() => session?.openTalk?.({ openers: TALK_OPENERS })} data-testid="money-talk-open">
                Tell Claude what you spent
              </Button>
            </div>
          </Tile>
        ) : null}

        {profile?.settings.excludeMoney ? (
          <p className="m-0 px-1 text-[13px] text-ash" data-testid="money-private">
            Money is kept out of prompts. Claude can still keep a line you say, but does not see these figures.
          </p>
        ) : null}

        {t.categories.length ? (
          <Tile title="Where it went" note={`${t.categories.length} ${t.categories.length === 1 ? 'category' : 'categories'}`} data-testid="money-categories">
            <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
              {t.categories.map((c) => (
                <li key={c.category} className="flex items-center gap-3" data-testid="money-category-row">
                  <span className="w-24 shrink-0 truncate">{c.category}</span>
                  <Bar value={c.amount} max={topCat || 1} />
                  <span className="w-24 shrink-0 text-right tabular-nums">{rupees(c.amount)}</span>
                </li>
              ))}
            </ul>
          </Tile>
        ) : null}

        <Tile
          title="Day by day"
          note={rows?.length ? `${rows.length} ${rows.length === 1 ? 'line' : 'lines'}` : undefined}
          action={
            !adding ? (
              <Button type="button" variant={canTalk ? 'text' : 'primary'} className={canTalk ? 'min-h-11 text-[14px]' : ''} onClick={() => setAdding(true)} data-testid="money-add">
                Add a line
              </Button>
            ) : undefined
          }
          data-testid="money-days"
        >
          {removed ? (
            <div className="flex min-h-11 items-center justify-between gap-3 text-[14px]" aria-live="polite" data-testid="money-removed">
              <span>
                Removed {rupees(removed.amount)}
                {removed.category ? ` ${removed.category}` : ''}.
              </span>
              <Button type="button" variant="text" className="min-h-11" onClick={() => void undo()} data-testid="money-undo">
                Undo
              </Button>
            </div>
          ) : null}
          {adding ? (
            <LineForm initial={{ date: month === current ? today : `${month}-01` }} saveLabel="Add" onSave={saveNew} onCancel={() => setAdding(false)} />
          ) : null}
          {days.length ? (
            <div className="flex flex-col">
              {days.map((d) => {
                const out = d.rows.filter((r) => r.kind !== 'in').reduce((a, r) => a + r.amount, 0);
                return (
                  <div key={d.date} className="flex flex-col border-t border-line pt-2.5 first:border-t-0" data-testid="money-day">
                    <div className="flex items-baseline justify-between gap-3 text-[13px] text-ash">
                      <span>{d.date === today ? `Today, ${dayLabel(d.date)}` : dayLabel(d.date)}</span>
                      {out ? <span className="tabular-nums">{rupees(out)} out</span> : null}
                    </div>
                    <ul className="m-0 flex list-none flex-col p-0">
                      {d.rows.map((s) =>
                        editing === s.id ? (
                          <li key={s.id}>
                            <LineForm
                              initial={s}
                              onSave={(v) => saveEdit(s.id, v)}
                              onCancel={() => setEditing(null)}
                              onRemove={() => {
                                setEditing(null);
                                void remove(s.id);
                              }}
                            />
                          </li>
                        ) : (
                          <SpendRow key={s.id} s={s} onEdit={() => setEditing(s.id)} />
                        ),
                      )}
                    </ul>
                  </div>
                );
              })}
            </div>
          ) : rows && !adding ? (
            <p className="m-0 text-ash">
              {canTalk ? 'Tell Claude what you spent, with the number, and it shows up here by day.' : 'Add what you spent today, and it shows up here by day.'}
            </p>
          ) : null}
        </Tile>
      </div>
    </Page>
  );
}

function Figure({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[13px] text-bone-mute">{label}</span>
      <span className="figure text-[34px]" data-testid={testId}>
        {value}
      </span>
    </div>
  );
}

function SpendRow({ s, onEdit }: { s: Spend; onEdit(): void }) {
  const what = [s.category, s.text].filter(Boolean).join(', ');
  return (
    <li className="flex min-h-11 items-center justify-between gap-3" data-testid="money-line">
      <span className="min-w-0">
        <span className={`tabular-nums ${s.kind === 'in' ? 'text-good' : ''}`}>
          {s.kind === 'in' ? '+' : ''}
          {rupees(s.amount)}
        </span>
        {s.kind === 'in' ? <span className="text-ash"> in</span> : null}
        {what ? <span className="text-ash"> {what}</span> : null}
      </span>
      <Button type="button" variant="text" className="min-h-11 shrink-0 text-[13px]" onClick={onEdit} aria-label={`Edit ${rupees(s.amount)}${what ? ` ${what}` : ''}`} data-testid="money-edit">
        Edit
      </Button>
    </li>
  );
}

/** The month's budget: set, changed or cleared here. Kept in settings, on this device's game. */
function BudgetLine({ budget }: { budget: number | undefined }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!value.trim()) {
      await profileRepo.updateSettings({ monthBudget: undefined });
      setOpen(false);
      return;
    }
    const n = cleanAmount(value);
    if (n === undefined || n > SPEND_MAX) {
      setError('Enter a budget above ₹0, or leave it empty to clear it.');
      return;
    }
    await profileRepo.updateSettings({ monthBudget: n });
    setError(null);
    setOpen(false);
  }

  if (open) {
    return (
      <form
        className="flex flex-col gap-2 pt-2"
        onSubmit={(e) => void save(e)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
        }}
        data-testid="money-budget-form"
      >
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] text-bone-mute">Budget for a month, in rupees</span>
          <div className="flex gap-2">
            <TextInput inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} autoFocus className="w-40" data-testid="money-budget-input" />
            <Button type="submit" variant="outline">
              Save
            </Button>
          </div>
        </label>
        {error ? (
          <p className="m-0 text-[14px] text-bone-ink" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    );
  }
  return (
    <div className="flex min-h-11 items-center gap-3 text-[14px]">
      <span className="text-bone-mute">{budget ? `Budget ${rupees(budget)} a month.` : 'No budget set.'}</span>
      <Button
        type="button"
        variant="text"
        className="min-h-11 text-bone-ink"
        onClick={() => {
          setValue(budget ? String(budget) : '');
          setOpen(true);
        }}
        data-testid="money-budget"
      >
        {budget ? 'Change' : 'Set a budget'}
      </Button>
    </div>
  );
}
