// Time's projects in the phone menu sheet (money planning brief, rev 4,
// 1.2): the active ones, most recently used on this device first, then by
// name; at most five, then All projects. Pure.

export interface MenuProject {
  id: string;
  name: string;
  hue: string;
  open: number;
}

/** Recently used first, then the other active projects by name; at most `limit`. */
export function recentProjects(projects: { id: string; name: string; hue: string; open: number; status: string }[], recent: string[], limit = 5): { shown: MenuProject[]; more: boolean } {
  const active = projects.filter((p) => p.status === 'Active');
  const rank = new Map(recent.map((id, i) => [id, i]));
  const sorted = [...active].sort((a, b) => (rank.get(a.id) ?? 1e6) - (rank.get(b.id) ?? 1e6) || a.name.localeCompare(b.name));
  return { shown: sorted.slice(0, limit).map(({ id, name, hue, open }) => ({ id, name, hue, open })), more: sorted.length > limit };
}
