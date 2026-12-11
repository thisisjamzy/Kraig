'use client';

// The phone menu sheet's live figures (money planning brief, revision 4,
// section 1.2): Payments' count due, Tasks' late count, Today's "Now" while
// a block is running, and Time's projects, most recently used first. Each
// mode has its own hook so the sheet only loads the mode it shows.

import { useEffect, useMemo } from 'react';
import { useReadyToPay } from '@/src/shared/hooks/useReadyToPay';
import { useAllTasks } from '@/src/shared/hooks/useAllTasks';
import { overdueTasks } from '@/src/shared/firestore/taskInsights';
import { actionableTasks } from '@/src/shared/tasks/recurringTasks';
import { useLogic as useTimeHome } from '@/src/logic/timeHome/useLogic';
import { useOrganise } from '@/src/logic/organise/useOrganise';
import { recentProjects } from '@/src/viewmodels/menuProjects';

/** Money: the count of payments ready now (the same count as the web nav). */
export function useMoneyMenu() {
  const { ready } = useReadyToPay();
  return { paymentsDue: ready.length };
}

const RECENT_KEY = 'dreda.menu.recentProjects';
const PROJECT_PAGE = /^\/projects\/(?!all$|new$|focus|calendar|insights|analytics|plan)([^/]+)/;

function readRecent(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Remembers the projects opened on this device, newest first (at most 20). */
export function useRecentProjectTracker(pathname: string | null) {
  useEffect(() => {
    const id = pathname ? PROJECT_PAGE.exec(pathname)?.[1] : null;
    if (!id) return;
    try {
      const next = [id, ...readRecent().filter((x) => x !== id)].slice(0, 20);
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      // Storage blocked: the list falls back to active projects by name.
    }
  }, [pathname]);
}

/** Time: Tasks' late count, Today's "Now", and the projects list. */
export function useTimeMenu() {
  const { data: taskDocs } = useAllTasks();
  const late = useMemo(() => overdueTasks(actionableTasks(taskDocs)).length, [taskDocs]);
  const home = useTimeHome();
  const running = home.agenda.some((a) => a.kind === 'item' && a.now);
  const o = useOrganise();
  const projects = useMemo(() => recentProjects(o.projects.map((p) => ({ id: p.id, name: p.name, hue: p.hue, open: p.open, status: p.status })), typeof window === 'undefined' ? [] : readRecent()), [o.projects]);
  return { late, running, projects: projects.shown, moreProjects: projects.more, loading: o.loading };
}
