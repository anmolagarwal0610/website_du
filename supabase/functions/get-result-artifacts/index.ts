import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const tokenMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!tokenMatch) {
      return new Response(JSON.stringify({ error: "Invalid authorization" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const token = tokenMatch[1];

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser(token);
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const caseId: string | undefined = body.caseId;
    const kinds: string[] | undefined = Array.isArray(body.kinds) ? body.kinds : undefined;
    const paths: string[] | undefined = Array.isArray(body.paths) ? body.paths : undefined;

    if (!caseId) {
      return new Response(JSON.stringify({ error: "Missing caseId" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Verify access (owner or admin)
    const { data: caseData, error: caseError } = await supabase
      .from("cases")
      .select("creator_id")
      .eq("id", caseId)
      .single();
    if (caseError || !caseData) {
      return new Response(JSON.stringify({ error: "Case not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const isOwner = caseData.creator_id === user.id;
    const { data: isAdmin } = await supabase.rpc("has_role", { _user_id: user.id, _role: "admin" });
    if (!isOwner && !isAdmin) {
      return new Response(JSON.stringify({ error: "Access denied" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Get current result_file for this case
    const { data: rf, error: rfErr } = await supabase
      .from("result_files")
      .select("id")
      .eq("case_id", caseId)
      .eq("file_type", "result_zip")
      .eq("is_current", true)
      .maybeSingle();
    if (rfErr || !rf) {
      return new Response(JSON.stringify({ artifacts: [], notFound: true }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Paginate to bypass PostgREST's default 1000-row cap. Result sets with
    // 1000+ artifacts (e.g. cases with many raw_transactions_/POI_/sankey
    // entries) were previously truncated, causing the frontend to "lose"
    // raw/summary/sankey buttons even though the files existed in storage.
    const PAGE_SIZE = 1000;
    const artifacts: Array<{ kind: string; path: string; size_bytes: number | null; sha256: string | null }> = [];
    let offset = 0;
    while (true) {
      let query = supabase
        .from("result_artifacts")
        .select("kind, path, size_bytes, sha256")
        .eq("result_file_id", rf.id)
        .order("path", { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);
      if (kinds && kinds.length > 0) query = query.in("kind", kinds);
      if (paths && paths.length > 0) query = query.in("path", paths);

      const { data: page, error: artErr } = await query;
      if (artErr) throw artErr;
      if (!page || page.length === 0) break;
      artifacts.push(...page);
      if (page.length < PAGE_SIZE) break;
      offset += PAGE_SIZE;
    }
    console.log(`[get-result-artifacts] case=${caseId} fetched ${artifacts.length} artifact rows`);

    if (!artifacts || artifacts.length === 0) {
      return new Response(JSON.stringify({ artifacts: [], notFound: true }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Sign URLs in batch (1 hour)
    const signed = await Promise.all(
      artifacts.map(async (a) => {
        const { data, error } = await supabase.storage
          .from("result-files")
          .createSignedUrl(a.path, 3600);
        return {
          kind: a.kind,
          path: a.path,
          size: a.size_bytes,
          sha256: a.sha256,
          signedUrl: error ? null : data?.signedUrl ?? null,
        };
      })
    );

    return new Response(JSON.stringify({ artifacts: signed }), {
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
        "Cache-Control": "private, max-age=1800",
      },
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Unknown error";
    console.error("[get-result-artifacts] error:", msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});