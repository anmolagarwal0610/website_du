import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

const PROMPT_FLAG = "loc-perm-prompt";
const HANDLED_FLAG = "loc-perm-handled";

function fireLog(payload: Record<string, unknown>) {
  supabase.functions
    .invoke("log-login", { body: payload })
    .catch((e) => console.warn("log-login failed", e));
}

export default function LocationPermissionBanner() {
  const { user } = useAuth();

  useEffect(() => {
    if (!user) return;
    if (!("geolocation" in navigator)) return;
    try {
      if (sessionStorage.getItem(HANDLED_FLAG)) return;
      if (!sessionStorage.getItem(PROMPT_FLAG)) return;
      sessionStorage.setItem(HANDLED_FLAG, "1");
      sessionStorage.removeItem(PROMPT_FLAG);
    } catch {}

    // Fire native browser prompt in parallel; do not block UI.
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        fireLog({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          locationGranted: true,
          source: "post_login_prompt",
        });
      },
      (err) => {
        fireLog({
          locationGranted: false,
          locationError: err.message || "geolocation_error",
          source: "post_login_prompt",
        });
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }, [user]);

  return null;
}