import { useQuery } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { MapPin, Monitor, Globe, ShieldCheck, ShieldOff } from "lucide-react";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}

interface LoginLog {
  id: string;
  created_at: string;
  ip_address: string | null;
  user_agent: string | null;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  location_granted: boolean;
  city: string | null;
  region: string | null;
  country: string | null;
}

function parseDevice(ua: string | null): string {
  if (!ua) return "Unknown device";
  const browser =
    /Edg\//.test(ua) ? "Edge" :
    /Chrome\//.test(ua) ? "Chrome" :
    /Firefox\//.test(ua) ? "Firefox" :
    /Safari\//.test(ua) ? "Safari" : "Browser";
  const os =
    /Windows/.test(ua) ? "Windows" :
    /Mac OS X/.test(ua) ? "macOS" :
    /Android/.test(ua) ? "Android" :
    /iPhone|iPad|iOS/.test(ua) ? "iOS" :
    /Linux/.test(ua) ? "Linux" : "Unknown OS";
  return `${browser} · ${os}`;
}

function formatLogDate(iso: string): string {
  const d = new Date(iso);
  try {
    const main = new Intl.DateTimeFormat(undefined, {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
    const tzPart = new Intl.DateTimeFormat(undefined, {
      hour: "2-digit",
      timeZoneName: "short",
    })
      .formatToParts(d)
      .find((p) => p.type === "timeZoneName")?.value;
    return tzPart ? `${main} ${tzPart}` : main;
  } catch {
    return d.toLocaleString();
  }
}

export function LoginHistoryDialog({ open, onOpenChange }: Props) {
  const { user } = useAuth();

  const { data, isLoading } = useQuery({
    queryKey: ["login-logs", user?.id],
    enabled: !!user?.id && open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("login_logs" as any)
        .select(
          "id, created_at, ip_address, user_agent, latitude, longitude, accuracy, location_granted, city, region, country"
        )
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;
      return (data ?? []) as unknown as LoginLog[];
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Login activity</DialogTitle>
          <DialogDescription>
            Last 30 sign-ins for your account. Review for any unrecognized activity and contact support if anything looks unfamiliar.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] overflow-y-auto pr-3">
          {isLoading ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              Loading login history…
            </div>
          ) : !data || data.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No login activity recorded yet.
            </div>
          ) : (
            <ul className="space-y-3">
              {data.map((log) => {
                const ipLoc = [log.city, log.region, log.country]
                  .filter(Boolean)
                  .join(", ");
                return (
                  <li
                    key={log.id}
                    className="rounded-lg border bg-card p-4 hover:bg-accent/30 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center gap-2 text-sm font-medium">
                          <Monitor className="h-4 w-4 text-muted-foreground shrink-0" />
                          <span className="truncate">{parseDevice(log.user_agent)}</span>
                        </div>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Globe className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">
                            {log.ip_address || "Unknown IP"}
                            {ipLoc ? ` · ${ipLoc}` : ""}
                          </span>
                        </div>
                        {log.location_granted && log.latitude != null && log.longitude != null ? (
                          <div className="flex items-center gap-2 text-xs">
                            <MapPin className="h-3.5 w-3.5 text-primary shrink-0" />
                        <a
                              href={`https://www.google.com/maps/search/?api=1&query=${Number(log.latitude)},${Number(log.longitude)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-primary hover:underline"
                            >
                              {log.latitude.toFixed(5)}, {log.longitude.toFixed(5)}
                            </a>
                            {log.accuracy != null && (
                              <span className="text-muted-foreground">
                                (±{Math.round(log.accuracy)} m)
                              </span>
                            )}
                          </div>
                        ) : null}
                      </div>
                      <div className="flex flex-col items-end gap-2 shrink-0">
                        <span className="text-xs text-muted-foreground whitespace-nowrap">
                          {formatLogDate(log.created_at)}
                        </span>
                        {log.location_granted ? (
                          <Badge variant="secondary" className="gap-1">
                            <ShieldCheck className="h-3 w-3" />
                            Location shared
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="gap-1">
                            <ShieldOff className="h-3 w-3" />
                            Location off
                          </Badge>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}