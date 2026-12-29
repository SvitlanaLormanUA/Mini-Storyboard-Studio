import { useCallback, useEffect, useState } from "react";
import { HEARTBEAT_MS, PING, SIGNED_OUT, type AppState } from "../../shared/types.ts";

/** Live copy of the server state. The server is the only source of truth. */
export function useAppState() {
  const [state, setState] = useState<AppState | null>(null);
  const [online, setOnline] = useState(true);
  const [signedOut, setSignedOut] = useState(false);
  const onSignOut = useCallback(() => {
    // The next person at this computer must not see the previous one's board.
    setState(null);
    setOnline(true);
    setSignedOut(true);
  }, []);

  useEffect(() => {
    let socket: WebSocket;
    let timer: ReturnType<typeof setTimeout>;
    const drop = () => {
      clearTimeout(timer);
      // A late "close" of this socket must not break the next one.
      socket.onclose = null;
      socket.close();
    };
    // The browser may not notice a dead connection for minutes, and the board would
    // silently freeze. Hence the silence timeout.
    const reconnect = () => {
      drop();
      setOnline(false);
      timer = setTimeout(connect, 1000);
    };
    const connect = () => {
      const alive = () => {
        clearTimeout(timer);
        timer = setTimeout(reconnect, HEARTBEAT_MS * 2.5);
      };
      socket = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/events`);
      socket.onmessage = (event) => {
        alive();
        if (event.data === PING) return;
        setState(JSON.parse(event.data));
        setOnline(true);
      };
      socket.onclose = (event) => {
        if (event.code !== SIGNED_OUT) return reconnect();
        drop();
        onSignOut();
      };
      alive();
    };
    if (signedOut) return;
    connect();
    return drop;
  }, [signedOut, onSignOut]);

  return { state, online, signedOut, onSignIn: () => setSignedOut(false), onSignOut };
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
