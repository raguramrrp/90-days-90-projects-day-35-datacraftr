import { create } from 'zustand';

interface WorkspaceState {
  activeProjectId: number | null;
  activeFileId: number | null;
  toast: { type: 'success' | 'error' | 'info'; message: string } | null;
  setActiveProjectId: (id: number | null) => void;
  setActiveFileId: (id: number | null) => void;
  showToast: (type: 'success' | 'error' | 'info', message: string) => void;
  clearToast: () => void;
}

export const useWorkspaceStore = create<WorkspaceState>((set) => ({
  activeProjectId: null,
  activeFileId: null,
  toast: null,
  setActiveProjectId: (id) => set({ activeProjectId: id }),
  setActiveFileId: (id) => set({ activeFileId: id }),
  showToast: (type, message) => {
    set({ toast: { type, message } });
    setTimeout(() => {
      set((state) => (state.toast?.message === message ? { toast: null } : state));
    }, 4500);
  },
  clearToast: () => set({ toast: null }),
}));
