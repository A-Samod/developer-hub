import { addDays } from '@/lib/dates';
import { weekdayIndex } from '@/lib/schedule';
import type { Priority, Recurrence } from '@/types/models';

/**
 * Quick-add grammar (docs/PRODUCT_PLAN.md §6.5), e.g.
 *   "Fix invoice parser @advantis #bug !high mon-tue 14:00-15:00 ~6h every weekday ^personal"
 */

export type QuickAddContext = {
  today: string;
  workdayHours?: number;
  projects?: { id: string; name: string }[];
  categories?: { id: string; name: string }[];
  workspaces?: { id: string; name: string; slug: string; task_prefix: string }[];
};

export type QuickAddToken = {
  type: 'project' | 'category' | 'priority' | 'date' | 'time' | 'effort' | 'recurrence' | 'workspace';
  raw: string;
};

export type QuickAddResult = {
  title: string;
  projectId?: string;
  categoryId?: string;
  workspaceId?: string;
  priority?: Priority;
  startDate?: string;
  dueDate?: string;
  startTime?: string;
  endTime?: string;
  estimateMinutes?: number;
  recurrence?: Recurrence;
  tokens: QuickAddToken[];
};

const DAY_NAMES: Record<string, number> = {
  sun: 0, sunday: 0,
  mon: 1, monday: 1,
  tue: 2, tues: 2, tuesday: 2,
  wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6,
};

const MONTH_NAMES: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
  dec: 12, december: 12,
};

const PRIORITY_WORDS: Record<string, Priority> = {
  low: 'low', l: 'low', '4': 'low',
  med: 'medium', medium: 'medium', m: 'medium', '3': 'medium',
  high: 'high', h: 'high', '2': 'high',
  urgent: 'urgent', u: 'urgent', '1': 'urgent',
};

const DAY_RE = Object.keys(DAY_NAMES).sort((a, b) => b.length - a.length).join('|');
const MONTH_RE = Object.keys(MONTH_NAMES).sort((a, b) => b.length - a.length).join('|');
const REL_RE = `today|tod|tomorrow|tmr|tom|${DAY_RE}`;

// Token must stand alone: preceded by start/space and followed by space/end.
const B = '(?<=^|\\s)';
const E = '(?=\\s|$)';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Next occurrence of a weekday, today included. */
function nextWeekday(today: string, wd: number): string {
  const diff = (wd - weekdayIndex(today) + 7) % 7;
  return addDays(today, diff);
}

function relativeDay(word: string, today: string): string | null {
  const w = word.toLowerCase();
  if (w === 'today' || w === 'tod') return today;
  if (w === 'tomorrow' || w === 'tmr' || w === 'tom') return addDays(today, 1);
  if (w in DAY_NAMES) return nextWeekday(today, DAY_NAMES[w]);
  return null;
}

function monthDay(day: number, month: number, today: string): string | null {
  if (day < 1 || day > 31) return null;
  let year = Number(today.slice(0, 4));
  const candidate = (y: number) => `${y}-${pad(month)}-${pad(day)}`;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCMonth() !== month - 1) return null;
  if (candidate(year) < today) year += 1;
  return candidate(year);
}

function parseClock(h: string, m: string | undefined, ampm: string | undefined): string | null {
  let hour = Number(h);
  const minute = m ? Number(m) : 0;
  if (ampm) {
    const pm = ampm.toLowerCase() === 'pm';
    if (hour < 1 || hour > 12) return null;
    if (pm && hour !== 12) hour += 12;
    if (!pm && hour === 12) hour = 0;
  }
  if (hour > 23 || minute > 59) return null;
  return `${pad(hour)}:${pad(minute)}`;
}

function fuzzyFind<T extends { id: string; name: string }>(items: T[] | undefined, q: string): T | undefined {
  if (!items?.length) return undefined;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const needle = norm(q);
  if (!needle) return undefined;
  return (
    items.find((i) => norm(i.name) === needle) ??
    items.find((i) => norm(i.name).startsWith(needle)) ??
    items.find((i) => norm(i.name).includes(needle))
  );
}

export function parseQuickAdd(input: string, ctx: QuickAddContext): QuickAddResult {
  const { today } = ctx;
  const workdayHours = ctx.workdayHours ?? 8;
  const result: QuickAddResult = { title: '', tokens: [] };
  let text = ` ${input} `;

  const take = (re: RegExp, fn: (m: RegExpMatchArray) => QuickAddToken['type'] | null) => {
    const global = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    for (const m of text.matchAll(global)) {
      if (m.index === undefined) continue;
      const type = fn(m);
      if (!type) continue;
      result.tokens.push({ type, raw: m[0].trim() });
      text = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`;
      return true;
    }
    return false;
  };

  // ^workspace
  take(new RegExp(`${B}\\^([\\w-]+)${E}`, 'i'), (m) => {
    const q = m[1].toLowerCase();
    const ws = ctx.workspaces?.find(
      (w) => w.slug === q || w.task_prefix.toLowerCase() === q || w.name.toLowerCase().startsWith(q),
    );
    if (!ws) return null;
    result.workspaceId = ws.id;
    return 'workspace';
  });

  // @project
  take(new RegExp(`${B}@([\\w.-]+)${E}`, 'i'), (m) => {
    const p = fuzzyFind(ctx.projects, m[1]);
    if (!p) return null;
    result.projectId = p.id;
    return 'project';
  });

  // #category
  take(new RegExp(`${B}#([\\w.-]+)${E}`, 'i'), (m) => {
    const c = fuzzyFind(ctx.categories, m[1]);
    if (!c) return null;
    result.categoryId = c.id;
    return 'category';
  });

  // !priority
  take(new RegExp(`${B}!(low|med|medium|high|urgent|[1-4]|[lmhu])${E}`, 'i'), (m) => {
    result.priority = PRIORITY_WORDS[m[1].toLowerCase()];
    return 'priority';
  });

  // ~effort
  take(new RegExp(`${B}~(\\d+(?:\\.\\d+)?)\\s?(m|min|mins|h|hr|hrs|d|day|days)${E}`, 'i'), (m) => {
    const n = Number(m[1]);
    const unit = m[2].toLowerCase()[0];
    const mins = unit === 'm' ? n : unit === 'h' ? n * 60 : n * workdayHours * 60;
    if (!(mins > 0)) return null;
    result.estimateMinutes = Math.round(mins);
    return 'effort';
  });

  // every …
  take(
    new RegExp(`${B}every\\s+(day|weekday|week|2\\s+weeks|other\\s+week|month|${DAY_RE})${E}`, 'i'),
    (m) => {
      const w = m[1].toLowerCase().replace(/\s+/g, ' ');
      if (w === 'day') result.recurrence = { freq: 'daily', interval: 1 };
      else if (w === 'weekday') result.recurrence = { freq: 'weekdays', interval: 1 };
      else if (w === 'week') result.recurrence = { freq: 'weekly', interval: 1 };
      else if (w === '2 weeks' || w === 'other week') result.recurrence = { freq: 'weekly', interval: 2 };
      else if (w === 'month') result.recurrence = { freq: 'monthly', interval: 1 };
      else {
        result.recurrence = { freq: 'weekly', interval: 1 };
        result.dueDate = nextWeekday(today, DAY_NAMES[w]);
      }
      return 'recurrence';
    },
  );

  // time range: needs a colon or am/pm so it isn't confused with "14-16 dec"
  take(
    new RegExp(
      `${B}(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s?(am|pm)?\\s?(?:-|–|to)\\s?(\\d{1,2})(?::(\\d{2}))?\\s?(am|pm)?${E}`,
      'i',
    ),
    (m) => {
      if (!m[2] && !m[5] && !m[3] && !m[6]) return null;
      const endAmPm = m[6];
      const startAmPm = m[3] ?? (endAmPm && Number(m[1]) <= Number(m[4]) ? endAmPm : undefined);
      const start = parseClock(m[1], m[2], startAmPm);
      const end = parseClock(m[4], m[5], endAmPm);
      if (!start || !end || end <= start) return null;
      result.startTime = start;
      result.endTime = end;
      return 'time';
    },
  ) ||
    // single time: "at 15:00", "at 3pm", "15:30", "3pm"
    take(new RegExp(`${B}(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s?(am|pm)?${E}`, 'i'), (m) => {
      const hasAt = /^at\s/i.test(m[0].trim());
      if (!m[2] && !m[3] && !hasAt) return null;
      const t = parseClock(m[1], m[2], m[3]);
      if (!t) return null;
      result.startTime = t;
      return 'time';
    });

  // date ranges
  const rangeTaken =
    take(new RegExp(`${B}(${REL_RE})\\s?(?:-|–|to)\\s?(${REL_RE})${E}`, 'i'), (m) => {
      const s = relativeDay(m[1], today);
      if (!s) return null;
      let e = relativeDay(m[2], s);
      if (!e) return null;
      if (e < s) e = addDays(e, 7);
      result.startDate = s;
      result.dueDate = e;
      return 'date';
    }) ||
    take(new RegExp(`${B}(\\d{1,2})\\s?(?:-|–)\\s?(\\d{1,2})\\s+(${MONTH_RE})${E}`, 'i'), (m) => {
      const month = MONTH_NAMES[m[3].toLowerCase()];
      const s = monthDay(Number(m[1]), month, today);
      const e = s ? monthDay(Number(m[2]), month, s) : null;
      if (!s || !e || e < s) return null;
      result.startDate = s;
      result.dueDate = e;
      return 'date';
    });

  // single dates
  if (!rangeTaken && !result.dueDate) {
    take(new RegExp(`${B}next\\s+week${E}`, 'i'), () => {
      result.dueDate = nextWeekday(addDays(today, 1), 1);
      return 'date';
    }) ||
      take(new RegExp(`${B}in\\s+(\\d{1,3})\\s+(day|days|week|weeks)${E}`, 'i'), (m) => {
        const n = Number(m[1]) * (m[2].toLowerCase().startsWith('week') ? 7 : 1);
        result.dueDate = addDays(today, n);
        return 'date';
      }) ||
      take(new RegExp(`${B}(\\d{4})-(\\d{2})-(\\d{2})${E}`), (m) => {
        result.dueDate = `${m[1]}-${m[2]}-${m[3]}`;
        return 'date';
      }) ||
      take(new RegExp(`${B}(\\d{1,2})\\s+(${MONTH_RE})${E}`, 'i'), (m) => {
        const d = monthDay(Number(m[1]), MONTH_NAMES[m[2].toLowerCase()], today);
        if (!d) return null;
        result.dueDate = d;
        return 'date';
      }) ||
      take(new RegExp(`${B}(${MONTH_RE})\\s+(\\d{1,2})${E}`, 'i'), (m) => {
        const d = monthDay(Number(m[2]), MONTH_NAMES[m[1].toLowerCase()], today);
        if (!d) return null;
        result.dueDate = d;
        return 'date';
      }) ||
      take(new RegExp(`${B}(${REL_RE})${E}`, 'i'), (m) => {
        const d = relativeDay(m[1], today);
        if (!d) return null;
        result.dueDate = d;
        return 'date';
      });
  }

  // "for 2d" — span of N days starting on the date given (or today)
  take(new RegExp(`${B}for\\s+(\\d{1,2})\\s?(d|day|days)${E}`, 'i'), (m) => {
    const n = Number(m[1]);
    if (n < 1) return null;
    const start = result.startDate ?? result.dueDate ?? today;
    result.startDate = n > 1 ? start : undefined;
    result.dueDate = addDays(start, n - 1);
    return 'date';
  });

  // A time with no date means today.
  if (result.startTime && !result.dueDate) result.dueDate = today;
  // Recurrence with no date starts today.
  if (result.recurrence && !result.dueDate) result.dueDate = today;
  // Multi-day with times: end time belongs to the due day — keep as is.
  if (result.startDate && result.startDate === result.dueDate) result.startDate = undefined;

  result.title = text.replace(/\s+/g, ' ').trim();
  return result;
}
