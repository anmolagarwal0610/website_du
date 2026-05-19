import { useEffect, useState } from "react";
import { MapPin, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

const DISMISS_KEY = "loc-perm-dismissed";

function fireLog(payload: Record<string, unknown>) {
  supabase.functions
    .invoke("log-login", { body: payload })
    .catch((e) => console.warn("log-login failed", e));
}

export default function LocationPermissionBanner() {
  const { user } = useAuth();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!user) return;
    if (!("geolocation" in navigator)) return;
    try {
      if (sessionStorage.getItem(DISMISS_KEY)) return;
    } catch {}

    let cancelled = false;
    const check = async () => {
      try {
        // @ts-ignore
        if (navigator.permissions?.query) {
          const status = await navigator.permissions.query({
            name: "geolocation" as PermissionName,
          });
          if (cancelled) return;
          if (status.state === "granted" || status.state === "denied") {
            return;
          }
        }
        if (!cancelled) setVisible(true);
      } catch {
        if (!cancelled) setVisible(true);
      }
    };
    check();
    return () => {
      cancelled = true;
    };
  }, [user]);

  const dismiss = (reason: string) => {
    try {
      sessionStorage.setItem(DISMISS_KEY, "1");
    } catch {}
    setVisible(false);
    fireLog({ locationGranted: false, locationError: reason, source: "post_login_prompt" });
  };

  const allow = () => {
    setVisible(false);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        try {
          sessionStorage.setItem(DISMISS_KEY, "1");
        } catch {}
        fireLog({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          locationGranted: true,
          source: "post_login_prompt",
        });
      },
      (err) => {
        try {
          sessionStorage.setItem(DISMISS_KEY, "1");
        } catch {}
        fireLog({
          locationGranted: false,
          locationError: err.message || "geolocation_error",
          source: "post_login_prompt",
        });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  if (!visible) return null;

  return (
    <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border bg-card px-4 py-2.5 shadow-sm">
      <div className="flex items-center gap-2.5 min-w-0">
        <MapPin className="h-4 w-4 text-primary shrink-0" />
        <p className="text-sm text-foreground/90 truncate">
          Share your precise location to strengthen account security on this sign-in.
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <Button size="sm" variant="ghost" onClick={() => dismiss("user_dismissed")}>
          Not now
        </Button>
        <Button size="sm" onClick={allow}>
          Allow
        </Button>
        <button
          type="button"
          aria-label="Dismiss"
          onClick={() => dismiss("user_dismissed")}
          className="p-1 text-muted-foreground hover:text-foreground rounded-md"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}