import { create } from 'zustand';
import { getActiveFarmId, listFarms, setActiveFarmId } from './repository';
import type { Farm } from './types';

type FarmState = {
  farms: Farm[];
  activeFarmId: string | null;
  loading: boolean;
  refresh: () => Promise<void>;
  selectFarm: (id: string) => Promise<void>;
};

export const useFarmStore = create<FarmState>((set) => ({
  farms: [],
  activeFarmId: null,
  loading: true,
  refresh: async () => {
    set({ loading: true });
    try {
      const farms = await listFarms();
      const activeFarmId = await getActiveFarmId();
      set({ farms, activeFarmId });
    } finally {
      set({ loading: false });
    }
  },
  selectFarm: async (id) => {
    await setActiveFarmId(id);
    set({ activeFarmId: id });
  },
}));
