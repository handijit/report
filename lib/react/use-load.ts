import { ProgramRefusalError } from "@handijitcom/app-kit";
import { isServiceError } from "@handijitcom/data";
import { useCallback, useEffect, useEffectEvent, useState } from "react";

/**
 * What a page loads once: the value, or why not (a refusal's sentence; "" for a fault, which
 * `PatternState` says in the kit's words), and another try.
 */
type Loaded<T> = {
  readonly data: T | null;
  readonly error: string | null;
  readonly reload: () => void;
};

/** A refusal's own sentence; a fault is said with `fallback`, never with its own text. */
const sentenceOf = (error: unknown, fallback: string): string =>
  error instanceof ProgramRefusalError || isServiceError(error)
    ? error.message
    : fallback;

/** Loads a page's data when it opens, and again on `reload`. */
const useLoad = <T>(load: () => Promise<T>): Loaded<T> => {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<Omit<Loaded<T>, "reload">>({
    data: null,
    error: null,
  });
  const start = useEffectEvent((isCurrent: () => boolean) => {
    load().then(
      (data) => {
        if (isCurrent()) setState({ data, error: null });
      },
      (error: unknown) => {
        if (isCurrent()) setState({ data: null, error: sentenceOf(error, "") });
      }
    );
  });
  useEffect(() => {
    let isCurrent = true;
    start(() => isCurrent);
    return () => {
      isCurrent = false;
    };
  }, [attempt]);
  const reload = useCallback(() => {
    setState({ data: null, error: null });
    setAttempt((value) => value + 1);
  }, []);
  return { ...state, reload };
};

export { sentenceOf, useLoad };
