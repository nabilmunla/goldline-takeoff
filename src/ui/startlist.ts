// What the start screen's list and the backups say when something is not there (no React: tested in plain node).
import type { ProjectEntry } from '../engine/projects';

/** why the list is empty: no project at all, or none where one is looking (null: it is not empty, or it is not read yet).
 *  An empty folder said "No take-off projects yet" to a team with dozens of them (B5-2). */
export function emptyList(o: { read: boolean; all: number; shown: number; search: string; where: string }): 'none' | 'folder' | 'unfiled' | 'search' | null {
  if (!o.read || o.shown > 0) return null;
  if (o.all === 0) return 'none';
  if (o.search.trim()) return 'search';
  return o.where === 'none' ? 'unfiled' : o.where === 'all' ? 'none' : 'folder';
}

/** is the project of a backup gone from the list? Only when the list has been read: before that nobody knows (B5-3) */
export const isGone = (projects: ProjectEntry[] | null, projectId: string | undefined): boolean => !!projects && !!projectId && !projects.some((p) => p.meta.id === projectId);
