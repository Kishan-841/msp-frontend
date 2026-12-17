import { create } from 'zustand';
import api from '@/lib/axios';
import { TASKS, isMine, type TaskKey } from '@/lib/tasks';
import { useAuthStore } from '@/stores/auth-store';

interface TaskState {
  tasks: { key: TaskKey; count: number }[];
  /** Badge per sidebar section — only work that's this user's job, by role ("waiting" excluded) */
  badges: Record<string, number>;
  /** Badge per page tab ("accounts:vendors:bills", "quotes:pending"…) — same rule */
  tabBadges: Record<string, number>;
  fetchCounts: () => Promise<void>;
  reset: () => void;
}

let inflight: Promise<void> | null = null;
let dirty = false;

export const useTaskStore = create<TaskState>((set) => ({
  tasks: [],
  badges: {},
  tabBadges: {},
  reset: () => set({ tasks: [], badges: {}, tabBadges: {} }),

  // Called on load and whenever the socket says data changed. Concurrent calls share one request;
  // a call that arrives while one is running marks it dirty so it runs once more afterwards
  // (that request may have read the data before the change).
  fetchCounts: () => {
    if (inflight) {
      dirty = true;
      return inflight;
    }
    inflight = (async () => {
      try {
        const { data } = await api.get('/tasks/counts');
        const tasks = (data.data ?? []) as { key: TaskKey; count: number }[];
        const role = useAuthStore.getState().user?.role;
        const badges: Record<string, number> = {};
        const tabBadges: Record<string, number> = {};
        for (const t of tasks) {
          const info = TASKS[t.key];
          if (!info || t.count <= 0 || !isMine(t.key, role)) continue;
          badges[info.section] = (badges[info.section] ?? 0) + t.count;
          for (const tab of info.tabs ?? []) tabBadges[tab] = (tabBadges[tab] ?? 0) + t.count;
        }
        set({ tasks, badges, tabBadges });
      } catch {
        // silently keep the last counts
      } finally {
        inflight = null;
        if (dirty) {
          dirty = false;
          void useTaskStore.getState().fetchCounts();
        }
      }
    })();
    return inflight;
  },
}));
