import { useEffect, useRef, useState, useCallback } from "react";
import { Bell } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { getCases, type CaseRecord } from "@/api/cases";

interface NotificationItem {
  id: string;
  caseId: string;
  caseName: string;
  colorHex?: string;
  createdAt: string;
  read: boolean;
  /** Signature used to dedupe across reloads (caseId + updated_at). */
  sig?: string;
}

const MAX_NOTIFICATIONS = 50;
const storageKey = (uid: string) => `notifications:${uid}`;
const lastSeenKey = (uid: string) => `notifications:lastSeen:${uid}`;

function readStored(uid: string): NotificationItem[] {
  try {
    const raw = localStorage.getItem(storageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStored(uid: string, items: NotificationItem[]) {
  try {
    localStorage.setItem(storageKey(uid), JSON.stringify(items.slice(0, MAX_NOTIFICATIONS)));
  } catch {
    /* ignore */
  }
}

function formatRelative(iso: string): string {
  const d = new Date(iso);
  const diff = Date.now() - d.getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.floor(h / 24);
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString();
}

export default function NotificationBell() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const notifiedSigsRef = useRef<Set<string>>(new Set());
  const bootstrappedRef = useRef<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Init audio
  useEffect(() => {
    audioRef.current = new Audio("/sounds/notification.mp3");
    audioRef.current.volume = 0.4;
    audioRef.current.preload = "auto";
  }, []);

  // Load stored notifications on user change
  useEffect(() => {
    if (!user?.id) {
      setItems([]);
      notifiedSigsRef.current = new Set();
      bootstrappedRef.current = null;
      return;
    }
    const stored = readStored(user.id);
    setItems(stored);
    notifiedSigsRef.current = new Set(
      stored.map((i) => i.sig).filter((s): s is string => !!s)
    );
  }, [user?.id]);

  // Cross-tab sync
  useEffect(() => {
    if (!user?.id) return;
    const onStorage = (e: StorageEvent) => {
      if (e.key === storageKey(user.id)) {
        setItems(readStored(user.id));
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [user?.id]);

  const addNotification = useCallback(
    (c: CaseRecord, opts?: { silent?: boolean }) => {
      if (!user?.id) return;
      const sig = `${c.id}:${c.updated_at}`;
      if (notifiedSigsRef.current.has(sig)) return;
      notifiedSigsRef.current.add(sig);
      const item: NotificationItem = {
        id: `${c.id}-${c.updated_at}-${Date.now()}`,
        caseId: c.id,
        caseName: c.name,
        colorHex: c.color_hex,
        createdAt: c.updated_at || new Date().toISOString(),
        read: false,
        sig,
      };
      setItems((prev) => {
        const next = [item, ...prev].slice(0, MAX_NOTIFICATIONS);
        writeStored(user.id, next);
        return next;
      });
      try {
        localStorage.setItem(lastSeenKey(user.id), new Date().toISOString());
      } catch {
        /* ignore */
      }
      if (!opts?.silent) {
        try {
          const a = audioRef.current;
          if (a) {
            a.currentTime = 0;
            void a.play().catch(() => {});
          }
        } catch {
          /* ignore */
        }
      }
    },
    [user?.id]
  );

  // Backfill missed Ready transitions on mount/login, then subscribe to realtime
  useEffect(() => {
    if (!user?.id) return;
    const uid = user.id;

    // Backfill: any Ready cases updated since last seen become notifications.
    if (bootstrappedRef.current !== uid) {
      bootstrappedRef.current = uid;
      let lastSeen = 0;
      try {
        const raw = localStorage.getItem(lastSeenKey(uid));
        if (raw) lastSeen = new Date(raw).getTime();
      } catch { /* ignore */ }
      getCases()
        .then((cases) => {
          const ready = cases
            .filter((c) => c.status === "Ready" && c.creator_id === uid)
            .filter((c) => {
              const t = c.updated_at ? new Date(c.updated_at).getTime() : 0;
              // On very first run (no lastSeen), don't spam: seed sigs as already-notified.
              if (!lastSeen) {
                notifiedSigsRef.current.add(`${c.id}:${c.updated_at}`);
                return false;
              }
              return t > lastSeen;
            })
            .sort((a, b) =>
              new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime()
            );
          ready.forEach((c) => addNotification(c, { silent: true }));
          // Mark lastSeen now so we don't backfill the same items again.
          try {
            localStorage.setItem(lastSeenKey(uid), new Date().toISOString());
          } catch { /* ignore */ }
        })
        .catch(() => { /* ignore */ });
    }

    const channel = supabase
      .channel("notif-case-updates")
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "cases" },
        (payload) => {
          const next = payload.new as CaseRecord;
          if (!next || next.creator_id !== uid) return;
          if (next.status === "Ready") {
            addNotification(next);
          }
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, addNotification]);

  const unreadCount = items.filter((i) => !i.read).length;

  const handleItemClick = (item: NotificationItem) => {
    if (!user?.id) return;
    const next = items.map((i) => (i.id === item.id ? { ...i, read: true } : i));
    setItems(next);
    writeStored(user.id, next);
    setOpen(false);
    navigate(`/app/cases/${item.caseId}/results`);
  };

  const handleClearAll = () => {
    if (!user?.id) return;
    setItems([]);
    writeStored(user.id, []);
  };

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    // Mark all as read on open
    if (next && user?.id && unreadCount > 0) {
      const updated = items.map((i) => ({ ...i, read: true }));
      setItems(updated);
      writeStored(user.id, updated);
    }
  };

  if (!user) return null;

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative h-9 w-9"
          aria-label="Notifications"
        >
          <Bell className="h-[18px] w-[18px]" />
          {unreadCount > 0 && (
            <span
              className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-destructive ring-2 ring-background"
              aria-hidden
            />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-[360px] p-0 overflow-hidden"
      >
        <div className="px-4 py-3 border-b">
          <h3 className="text-sm font-semibold">Notifications</h3>
        </div>
        {items.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-muted-foreground">
            No notifications yet
          </div>
        ) : (
          <>
            <div
              className="overflow-y-auto"
              style={{ maxHeight: "320px" }}
            >
              {items.map((item) => (
                <button
                  key={item.id}
                  onClick={() => handleItemClick(item)}
                  className={cn(
                    "w-full text-left px-4 py-3 border-b last:border-b-0 hover:bg-muted/60 transition-colors flex gap-3 items-start",
                    !item.read && "bg-muted/30"
                  )}
                >
                  <span
                    className="mt-1.5 inline-block h-2 w-2 rounded-full flex-shrink-0"
                    style={{ backgroundColor: item.colorHex || "hsl(var(--primary))" }}
                    aria-hidden
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm leading-snug">
                      Case <span className="font-medium">"{item.caseName}"</span> is ready for analysis.
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {formatRelative(item.createdAt)}
                    </p>
                  </div>
                  {!item.read && (
                    <span
                      className="mt-2 h-2 w-2 rounded-full bg-destructive flex-shrink-0"
                      aria-hidden
                    />
                  )}
                </button>
              ))}
            </div>
            <div className="border-t px-3 py-2 flex justify-end">
              <Button
                variant="ghost"
                size="sm"
                onClick={handleClearAll}
                className="text-xs h-7"
              >
                Clear all
              </Button>
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}