/**
 * The notebook's pages. A page is found by its title (case and spacing ignored), so "rewrite the
 * training program" lands on the page that is already there instead of making a second one.
 */
import { db } from './db';
import { stamp } from './repo';
import type { AreaId, Page } from './types';
import { nowIso } from '@/lib/dates';

export const PAGE_TITLE_CHARS = 80;
export const PAGE_BODY_CHARS = 8000;
export const PAGE_SUMMARY_CHARS = 160;

/** What two titles are compared by. */
export function titleKey(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, ' ');
}

export interface PageDraft {
  title: string;
  body: string;
  summary?: string;
  area?: AreaId;
  by: Page['by'];
}

/** When the page's text was last written: `writtenAt`, or `updatedAt` for rows from before it. */
export function writtenAtOf(p: Page): string {
  return p.writtenAt ?? p.updatedAt;
}

/** Most recently written first. */
export function byWritten(a: Page, b: Page): number {
  return writtenAtOf(b).localeCompare(writtenAtOf(a));
}

function byShelfOrder(a: Page, b: Page): number {
  if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
  return byWritten(a, b);
}

export const pageRepo = {
  /** Pages in shelf order: pinned first, then the most recently written. Archived ones only on request. */
  async list(opts: { archived?: boolean } = {}): Promise<Page[]> {
    const rows = await db.pages.toArray();
    return rows.filter((p) => !!p.archivedAt === !!opts.archived).sort(byShelfOrder);
  },
  get(id: string): Promise<Page | undefined> {
    return db.pages.get(id);
  },
  /** The page with this title, archived or not. */
  async byTitle(title: string): Promise<Page | undefined> {
    const key = titleKey(title);
    if (!key) return undefined;
    return (await db.pages.toArray()).find((p) => titleKey(p.title) === key);
  },
  /**
   * Write a page by its title: a new page, or the whole new text of the one that has that title
   * (which also brings an archived page back). `summary` and `area` are kept when not given.
   */
  async save(draft: PageDraft): Promise<{ page: Page; created: boolean }> {
    const title = draft.title.trim().replace(/\s+/g, ' ').slice(0, PAGE_TITLE_CHARS);
    const body = draft.body.trim().slice(0, PAGE_BODY_CHARS);
    if (!title) throw new Error('A page needs a title.');
    if (!body) throw new Error('A page needs some text.');
    const summary = draft.summary?.trim().slice(0, PAGE_SUMMARY_CHARS) || undefined;
    return db.transaction('rw', db.pages, async () => {
      const existing = (await db.pages.toArray()).find((p) => titleKey(p.title) === titleKey(title));
      if (existing) {
        const { archivedAt: _gone, ...kept } = existing;
        const at = nowIso();
        const page: Page = { ...kept, title, body, summary: summary ?? existing.summary, area: draft.area ?? existing.area, by: draft.by, writtenAt: at, updatedAt: at };
        await db.pages.put(page);
        return { page, created: false };
      }
      const made = stamp<Page>({ title, body, summary, area: draft.area, by: draft.by });
      const page: Page = { ...made, writtenAt: made.createdAt };
      await db.pages.put(page);
      return { page, created: true };
    });
  },
  /**
   * Change fields of one page. Returns the page as stored, or undefined when it is gone. A change to
   * the title or the body counts as writing it (`writtenAt`); pinning, the summary and the area do not.
   */
  async update(id: string, changes: Partial<Pick<Page, 'title' | 'body' | 'summary' | 'area' | 'pinned' | 'by'>>): Promise<Page | undefined> {
    return db.transaction('rw', db.pages, async () => {
      const page = await db.pages.get(id);
      if (!page) return undefined;
      const at = nowIso();
      const wrote = (changes.title !== undefined && changes.title !== page.title) || (changes.body !== undefined && changes.body !== page.body);
      const next: Page = { ...page, ...changes, updatedAt: at, ...(wrote ? { writtenAt: at } : {}) };
      await db.pages.put(next);
      return next;
    });
  },
  /**
   * His own edit from the page itself: title, summary, area and body, marked as written by him.
   * Refuses an empty title or body, and a title another page already has.
   */
  async edit(id: string, changes: { title: string; body: string; summary?: string; area?: AreaId }): Promise<Page> {
    const title = changes.title.trim().replace(/\s+/g, ' ').slice(0, PAGE_TITLE_CHARS);
    const body = changes.body.replace(/\r\n?/g, '\n').trim().slice(0, PAGE_BODY_CHARS);
    if (!title) throw new Error('Give the page a title.');
    if (!body) throw new Error('Write something on the page, or put it away instead.');
    const summary = changes.summary?.trim().replace(/\s+/g, ' ').slice(0, PAGE_SUMMARY_CHARS) || undefined;
    return db.transaction('rw', db.pages, async () => {
      const page = await db.pages.get(id);
      if (!page) throw new Error('This page is not here any more.');
      const clash = (await db.pages.toArray()).find((p) => p.id !== id && titleKey(p.title) === titleKey(title));
      if (clash) throw new Error(`There is already a page called ${clash.title}. Pick another title.`);
      const at = nowIso();
      const next: Page = { ...page, title, body, summary, area: changes.area, by: 'you', writtenAt: at, updatedAt: at };
      await db.pages.put(next);
      return next;
    });
  },
  async archive(id: string): Promise<void> {
    await db.transaction('rw', db.pages, async () => {
      const page = await db.pages.get(id);
      if (page && !page.archivedAt) await db.pages.put({ ...page, archivedAt: nowIso(), updatedAt: nowIso() });
    });
  },
  async restore(id: string): Promise<void> {
    await db.transaction('rw', db.pages, async () => {
      const page = await db.pages.get(id);
      if (!page?.archivedAt) return;
      const { archivedAt: _gone, ...kept } = page;
      await db.pages.put({ ...kept, updatedAt: nowIso() });
    });
  },
  /** Delete for good. Only the player does this, from the page itself. */
  async remove(id: string): Promise<void> {
    await db.pages.delete(id);
  },
};
