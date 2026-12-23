import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
} from '@tanstack/react-query';

import type { Page } from './types';

/**
 * Data hooks shared by every page.
 *
 * - `useData(key, fn)`: one read.
 * - `usePaged(key, fn)`: a cursor-paged list; `items` is every page loaded so far.
 * - `useAction(fn)`: an action. On success it refetches everything, so lists and the dashboard
 *   reflect the change. Admin traffic is small, and this keeps pages simple. Pages show a success
 *   toast (useToast) once it's done; errors stay in the dialog or page that ran it.
 *
 * Keys start with the operation name, e.g. ['admin_list_claims', { status }].
 */
export function useData<T>(key: QueryKey, fn: () => Promise<T>, enabled = true) {
  return useQuery({ queryKey: key, queryFn: fn, enabled });
}

export function usePaged<T>(key: QueryKey, fn: (cursor: string | undefined) => Promise<Page<T>>, enabled = true) {
  const q = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) => fn(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  return { ...q, items };
}

export function useAction<A, R>(fn: (args: A) => Promise<R>, onDone?: (result: R) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (result) => {
      await qc.invalidateQueries();
      onDone?.(result);
    },
  });
}
