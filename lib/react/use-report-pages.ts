import type {
  ReportCursor,
  ReportPage,
  ReportRequest,
  ReportRow,
  ReportTotals,
} from "@handijitcom/report";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";

/** A report's pages as a screen holds them. */
type ReportPages = {
  /** Every row loaded so far, in order. */
  rows: readonly ReportRow[];
  /** Rows (or groups) the filter matches, once the first page answered. */
  total: number | undefined;
  /** The totals, once the first page answered. */
  totals: ReportTotals | undefined;
  /** The sentence under the table, once the first page answered; undefined for none. */
  note: string | undefined;
  /** More rows follow. */
  hasMore: boolean;
  /** The first page is loading. */
  isLoading: boolean;
  /** A further page is loading. */
  isLoadingMore: boolean;
  /** Why the last page failed, or null. */
  error: string | null;
  /** Asks for the next page (for `VirtualTable`'s `onEndReached`). */
  loadMore: () => void;
  /** Starts over from the first page. */
  reload: () => void;
};

type State = {
  rows: readonly ReportRow[];
  next: ReportCursor | null;
  total: number | undefined;
  totals: ReportTotals | undefined;
  note: string | undefined;
  isLoading: boolean;
  isLoadingMore: boolean;
  error: string | null;
};

const IDLE: State = {
  rows: [],
  next: null,
  total: undefined,
  totals: undefined,
  note: undefined,
  isLoading: false,
  isLoadingMore: false,
  error: null,
};

/** A failure's sentence: a ReportError's own, a thrown sentence, or the given fallback. */
const messageOf = (error: unknown, fallback: string): string => {
  if (typeof error === "string" && error !== "") return error;
  return error instanceof Error && error.message !== ""
    ? error.message
    : fallback;
};

/**
 * Loads a report page by page through the host's `fetchPage` (a call to the data process): the
 * first page when the request changes, the next from the last page's cursor on `loadMore`. An
 * answer to a request the screen has moved on from is dropped, so a slow first page never lands
 * over a newer filter. A null request loads nothing (a required filter is still empty).
 */
const useReportPages = (
  fetchPage: (request: ReportRequest) => Promise<ReportPage>,
  request: ReportRequest | null,
  fallbackError: string
): ReportPages => {
  const [state, setState] = useState<State>(IDLE);
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);
  const key = request === null ? null : JSON.stringify(request);

  // The first page of the request on screen; `current` tells a stale answer from the latest.
  const loadFirst = useEffectEvent((current: number) => {
    if (request === null) {
      setState(IDLE);
      return;
    }
    setState((previous) => ({ ...previous, isLoading: true, error: null }));
    fetchPage({ ...request, cursor: null }).then(
      (page) => {
        if (generation.current !== current) return;
        setState({
          rows: page.rows,
          next: page.next,
          total: page.total,
          totals: page.totals,
          note: page.note,
          isLoading: false,
          isLoadingMore: false,
          error: null,
        });
      },
      (error: unknown) => {
        if (generation.current !== current) return;
        setState({ ...IDLE, error: messageOf(error, fallbackError) });
      }
    );
  });

  useEffect(() => {
    generation.current += 1;
    loadFirst(generation.current);
  }, [key, attempt]);

  const { next, isLoading, isLoadingMore } = state;
  const loadMore = useCallback(() => {
    if (request === null || next === null || isLoading || isLoadingMore) return;
    const current = generation.current;
    setState((previous) => ({ ...previous, isLoadingMore: true, error: null }));
    fetchPage({ ...request, cursor: next }).then(
      (page) => {
        if (generation.current !== current) return;
        setState((previous) => ({
          ...previous,
          rows: [...previous.rows, ...page.rows],
          next: page.next,
          isLoadingMore: false,
        }));
      },
      (error: unknown) => {
        if (generation.current !== current) return;
        setState((previous) => ({
          ...previous,
          isLoadingMore: false,
          error: messageOf(error, fallbackError),
        }));
      }
    );
  }, [fetchPage, request, next, isLoading, isLoadingMore, fallbackError]);

  const reload = useCallback(() => {
    setAttempt((value) => value + 1);
  }, []);

  return {
    rows: state.rows,
    total: state.total,
    totals: state.totals,
    note: state.note,
    hasMore: state.next !== null,
    isLoading: state.isLoading,
    isLoadingMore: state.isLoadingMore,
    error: state.error,
    loadMore,
    reload,
  };
};

export type { ReportPages };
export { useReportPages };
