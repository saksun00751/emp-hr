"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";
import { toast } from "sonner";
import { getSupabaseAnonKey, getSupabaseUrl } from "@/lib/supabase/env";
import { REQUEST_TYPES, decisionNotice, trackPendingChanges, type PendingRequestGroup, type RequestType } from "@/lib/admin-request-types";

/** Catches anything Realtime missed (dropped socket, deleted rows). */
const POLL_MS = 60_000;
const DEBOUNCE_MS = 400;

const CHANGED_EVENT = "admin-requests-changed";

/** For a decision that does not revalidate the page, so no newer server counts arrive on their own. */
export function refreshRequestCounts() {
  window.dispatchEvent(new Event(CHANGED_EVENT));
}

const CountsContext = createContext<Record<string, number>>({});

/** Pending request count per menu href. */
export function useRequestCounts() {
  return useContext(CountsContext);
}

export function RequestBadge({ count, className = "" }: { count: number; className?: string }) {
  if (!count) return null;
  return (
    <span className={`inline-flex h-5 min-w-7 shrink-0 items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-semibold leading-none tabular-nums text-white ${className}`}>
      {count > 99 ? "99+" : count}
      <span className="sr-only"> คำขอรออนุมัติ</span>
    </span>
  );
}

function toCounts(groups: PendingRequestGroup[], previous: Record<string, number>) {
  return Object.fromEntries(
    groups.map((group) => {
      const href = REQUEST_TYPES.find((entry) => entry.type === group.type)!.href;
      return [href, group.count ?? previous[href] ?? 0];
    }),
  );
}

interface Seen {
  newest: number;
  ids: Set<string>;
}

/**
 * Keeps the badges current and announces new requests. Realtime is only the "something changed" signal; the numbers
 * and names always come from /api/admin/request-alerts, which checks permissions on the server.
 */
export function AdminRequestAlerts({ initial, children }: { initial: PendingRequestGroup[]; children: ReactNode }) {
  const router = useRouter();
  const [counts, setCounts] = useState(() => toCounts(initial, {}));
  // A decision made here re-renders the layout with newer server counts; take them without waiting for a signal.
  const [serverGroups, setServerGroups] = useState(initial);
  if (serverGroups !== initial) {
    setServerGroups(initial);
    setCounts((previous) => toCounts(initial, previous));
  }
  const seen = useRef(new Map<RequestType, Seen>());
  const tables = useMemo(
    () => initial.map((group) => REQUEST_TYPES.find((entry) => entry.type === group.type)!.table).join(","),
    [initial],
  );
  const seed = useRef(initial);
  // Kept across resubscribes: who each pending request belongs to, and which outcomes were already announced.
  const names = useRef(new Map<string, string>());
  const announced = useRef(new Set<string>());

  useEffect(() => {
    if (!tables) return;
    let stopped = false;
    let running = false;
    let again = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    /** Records what is pending now and returns the requests not seen before. A type's first reading is silent. */
    function remember(groups: PendingRequestGroup[]) {
      return groups.flatMap((group) => {
        if (group.count === null) return [];
        const known = seen.current.get(group.type);
        const fresh = known
          ? group.latest.filter((item) => !known.ids.has(item.id) && Date.parse(item.createdAt) >= known.newest)
          : [];
        const ids = known?.ids ?? new Set<string>();
        let newest = known?.newest ?? 0;
        for (const item of group.latest) {
          ids.add(item.id);
          names.current.set(item.id, item.personName);
          newest = Math.max(newest, Date.parse(item.createdAt));
        }
        seen.current.set(group.type, { ids, newest });
        return fresh.map((item) => ({ ...item, type: group.type }));
      });
    }

    function announce(fresh: ReturnType<typeof remember>) {
      if (!fresh.length) return;
      const entry = REQUEST_TYPES.find((candidate) => candidate.type === fresh[0].type)!;
      const open = () => {
        router.push(entry.href);
        router.refresh();
      };
      toast.info(fresh.length === 1 ? `${entry.label}ใหม่` : `มีคำขอใหม่ ${fresh.length} รายการ`, {
        description: fresh.length === 1 ? fresh[0].personName : fresh.slice(0, 3).map((item) => item.personName).join(", "),
        duration: 8000,
        action: { label: "ดูคำขอ", onClick: open },
      });
    }

    async function refresh() {
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        const response = await fetch("/api/admin/request-alerts", { cache: "no-store" });
        if (!response.ok) return;
        const { groups } = (await response.json()) as { groups: PendingRequestGroup[] };
        if (stopped) return;
        setCounts((previous) => toCounts(groups, previous));
        announce(remember(groups));
        // Decided or added elsewhere (Telegram, another Admin, the app): reload the server-rendered lists.
        if (pendingChanged(groups)) router.refresh();
      } catch {
        // Offline: the next signal or poll tries again.
      } finally {
        running = false;
        if (again && !stopped) {
          again = false;
          void refresh();
        }
      }
    }

    function schedule() {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), DEBOUNCE_MS);
    }

    /** Toasts a request that was just approved, rejected or cancelled, wherever that happened. */
    function announceDecision(table: string, row: Record<string, unknown>) {
      const { type } = REQUEST_TYPES.find((entry) => entry.table === table)!;
      const id = String(row.id);
      const notice = decisionNotice(type, row, names.current.has(id), Date.now());
      const key = `${id}:${String(row.status)}`;
      if (!notice || announced.current.has(key)) return;
      announced.current.add(key);
      toast[notice.tone](notice.title, { description: names.current.get(id), duration: 8000 });
    }

    remember(seed.current);
    const pendingChanged = trackPendingChanges(seed.current);

    // The cookie-reading client: a plain one would connect anonymously and RLS would hide every change.
    const supabase = createBrowserClient(getSupabaseUrl(), getSupabaseAnonKey());
    const channel = supabase.channel("admin-request-alerts");
    for (const table of tables.split(",")) {
      channel.on("postgres_changes", { event: "*", schema: "public", table }, (payload) => {
        if (payload.eventType === "UPDATE") announceDecision(table, payload.new);
        schedule();
      });
    }
    void supabase.auth.getSession().then(async ({ data }) => {
      if (stopped || !data.session) return;
      await supabase.realtime.setAuth(data.session.access_token);
      // Refetch once connected (and after every reconnect) to cover changes made in between.
      if (!stopped) channel.subscribe((status) => status === "SUBSCRIBED" && schedule());
    });

    const poll = setInterval(() => void refresh(), POLL_MS);
    const onVisible = () => document.visibilityState === "visible" && schedule();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(CHANGED_EVENT, schedule);

    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(CHANGED_EVENT, schedule);
      void supabase.removeChannel(channel);
    };
  }, [tables, router]);

  return <CountsContext.Provider value={counts}>{children}</CountsContext.Provider>;
}
