import { useCallback, useEffect, useState } from "react";
import { HEARTBEAT_MS, type AppState } from "../../shared/types.ts";

/** Live copy of the server state. The server is the only source of truth. */
export function useAppState() {
  const [state, setState] = useState<AppState | null>(null);
  const [online, setOnline] = useState(true);

  useEffect(() => {
    let source: EventSource;
    let timer: ReturnType<typeof setTimeout>;
    // EventSource alone is not enough: it gives up for good on an HTTP error, and the
    // Vite proxy keeps the stream open after the backend dies, so the board would
    // silently freeze. Hence the manual reconnect and the silence timeout.
    const reconnect = () => {
      clearTimeout(timer);
      source.close();
      setOnline(false);
      timer = setTimeout(connect, 1000);
    };
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(reconnect, HEARTBEAT_MS * 2.5);
    };
    const connect = () => {
      source = new EventSource("/api/events");
      source.onmessage = (event) => {
        alive();
        setState(JSON.parse(event.data));
        setOnline(true);
      };
      source.addEventListener("ping", alive);
      source.onerror = reconnect;
      alive();
    };
    connect();
    return () => {
      clearTimeout(timer);
      source.close();
    };
  }, []);

  return { state, online };
}

/** Current time, ticking every second while `active`. */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(Date.now());
    // The last known time may be old: catch up at once, not in a second.
    const first = setTimeout(tick);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [active]);
  return now;
}

/** Location hash as state: a reload or a shared link opens the same scene. */
export function useHash(): [string, (value: string) => void] {
  const [hash, setHash] = useState(() => location.hash.slice(1));
  useEffect(() => {
    const update = () => setHash(location.hash.slice(1));
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);
  const set = useCallback((value: string) => {
    location.hash = value;
    setHash(value);
  }, []);
  return [hash, set];
}

export type Act = (action: () => Promise<unknown>) => Promise<boolean>;

/** Runs a request and keeps the latest error for the message bar. */
export function useAct() {
  const [error, setError] = useState<string | null>(null);
  const act: Act = useCallback(async (action) => {
    try {
      await action();
      setError(null);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      return false;
    }
  }, []);
  return { act, error, clearError: () => setError(null) };
}
