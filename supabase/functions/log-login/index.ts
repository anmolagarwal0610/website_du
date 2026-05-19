import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Missing Authorization" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

    // Verify caller JWT
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) {
      return new Response(JSON.stringify({ error: "Invalid token" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const user = userData.user;

    const body = await req.json().catch(() => ({}));
    const latitude =
      typeof body.latitude === "number" ? body.latitude : null;
    const longitude =
      typeof body.longitude === "number" ? body.longitude : null;
    const accuracy =
      typeof body.accuracy === "number" ? body.accuracy : null;
    const locationGranted = Boolean(body.locationGranted);
    const locationError =
      typeof body.locationError === "string"
        ? body.locationError.slice(0, 500)
        : null;

    // Extract client IP from common proxy headers
    const xff = req.headers.get("x-forwarded-for") || "";
    const ip =
      xff.split(",")[0]?.trim() ||
      req.headers.get("cf-connecting-ip") ||
      req.headers.get("x-real-ip") ||
      null;
    const userAgent = req.headers.get("user-agent") || null;

    // Best-effort geo lookup from IP (no key required)
    let city: string | null = null;
    let region: string | null = null;
    let country: string | null = null;
    if (ip) {
      try {
        const r = await fetch(`https://ipapi.co/${ip}/json/`, {
          signal: AbortSignal.timeout(2500),
        });
        if (r.ok) {
          const g = await r.json();
          city = g.city ?? null;
          region = g.region ?? null;
          country = g.country_name ?? null;
        }
      } catch (_) {
        // ignore geo lookup failures
      }
    }

    const admin = createClient(supabaseUrl, serviceKey);
    const { error: insertErr } = await admin.from("login_logs").insert({
      user_id: user.id,
      email: user.email ?? null,
      ip_address: ip,
      user_agent: userAgent,
      latitude,
      longitude,
      accuracy,
      location_granted: locationGranted,
      location_error: locationError,
      city,
      region,
      country,
    });

    if (insertErr) {
      console.error("login_logs insert failed", insertErr);
      return new Response(JSON.stringify({ error: insertErr.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ ok: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("log-login error", e);
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});