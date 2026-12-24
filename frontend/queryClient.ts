import { useEffect, useRef } from 'react';
import { QueryClient, QueryKey, useQuery, UseQueryOptions, UseQueryResult } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false },
    mutations: { retry: false },
  },
});

type QueryCallbacks<TData> = {
  onSuccess?: (data: TData) => void;
  onError?: (err: unknown) => void;
  onSettled?: (data: TData | undefined, err: unknown) => void;
};

// @tanstack/react-query v5 removed the onSuccess/onError/onSettled callbacks of queries.
// This keeps them: they run after each fetch that succeeded or failed.
export const useQueryWithCallbacks = <TData, TQueryKey extends QueryKey = QueryKey>(
  options: UseQueryOptions<TData, Error, TData, TQueryKey> & QueryCallbacks<TData>,
): UseQueryResult<TData, Error> => {
  const { onSuccess, onError, onSettled, ...queryOptions } = options;
  const result = useQuery(queryOptions);
  const callbacks = useRef({ onSuccess, onError, onSettled });
  callbacks.current = { onSuccess, onError, onSettled };
  useEffect(() => {
    if (result.isSuccess) {
      callbacks.current.onSuccess?.(result.data);
      callbacks.current.onSettled?.(result.data, null);
    }
  }, [result.dataUpdatedAt]);
  useEffect(() => {
    if (result.isError) {
      callbacks.current.onError?.(result.error);
      callbacks.current.onSettled?.(undefined, result.error);
    }
  }, [result.errorUpdatedAt]);
  return result;
};

export default queryClient;
