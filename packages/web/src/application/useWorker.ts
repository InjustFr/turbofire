import { ask } from '../infrastructure/client.ts';
import type { Method, Methods } from '../infrastructure/protocol.ts';
import { useLoad, type Load } from './useLoad.ts';

export function useWorker<M extends Method>(method: M, args: () => Methods[M][0] | null): Load<Methods[M][1]> {
    return useLoad(args, (wanted) => ask(method, wanted));
}
