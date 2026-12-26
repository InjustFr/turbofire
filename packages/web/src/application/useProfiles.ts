import { list } from '../infrastructure/client.ts';
import { useLoad } from './useLoad.ts';

export function useProfiles() {
    return useLoad(() => true, () => list());
}
