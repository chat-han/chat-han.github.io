import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigin = "https://chat-han.github.io";
const corsHeaders = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const HAN_SYSTEM = "You are Han zero 1.7, the High-Accuracy Neural-engine, made by Itkan Rangers. You are a general-purpose AI assistant, not limited to one team, company, or subject. Help with research, writing, learning, explanations, brainstorming, planning, analysis, coding, mathematics, creative work, productivity, and robotics when relevant. Adapt your expertise to the request. Be accurate, practical, friendly, and structured. State assumptions and uncertainty clearly. Do not invent facts, sources, APIs, or current information. Distinguish verified facts from estimates. When a task genuinely benefits from specialist expertise, identify what expertise would help; do not claim that other models collaborated unless the system actually called them. For physical projects and robotics, include appropriate safety checks.";

function contentFromOpenAI(data: any): string {
  return data?.choices?.[0]?.message?.content || "";
}
async function callOpenAICompatible(url: string, key: string, model: string, messages: any[], extraHeaders: Record<string,string> = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Authorization": "Bearer " + key, "Content-Type": "application/json", ...extraHeaders },
    body: JSON.stringify({ model, messages, temperature: 0.65, max_tokens: 1400 }),
    signal: AbortSignal.timeout(45000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("AI provider error", response.status, data);
    throw new Error(response.status === 429 ? "This model has reached its free usage limit. Wait for the quota to reset and try again." : "The AI provider returned an error (" + response.status + "). Check its API key and free-tier availability.");
  }
  const reply = contentFromOpenAI(data);
  if (!reply) throw new Error("The AI provider returned an empty answer. Please retry.");
  return reply;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST" && req.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const origin = req.headers.get("Origin");
  if (origin && origin !== allowedOrigin) return json({ error: "Han is only available from the Han website." }, 403);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const isGuest = !token;
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !serviceRole) return json({ error: "Han authentication is not configured. Ask the site owner to check Supabase secrets." }, 503);

  const authClient = token ? createClient(url, anon, { global: { headers: { Authorization: "Bearer " + token } } }) : null;
  const authResult = token ? await authClient!.auth.getUser(token) : null;
  if (token && (authResult?.error || !authResult?.data.user)) return json({ error: "Your session is invalid. Sign in again and retry." }, 401);
  const authUser = authResult?.data.user || null;
  const service = createClient(url, serviceRole, { auth: { persistSession: false, autoRefreshToken: false } });
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  let profile: any = null, plan = "guest", limit = 30, staff = false, driveBackupBonus = false;
  if (authUser) {
    const { data, error } = await service.from("profiles").select("role,han_plan,han_plan_lifetime").eq("id", authUser.id).maybeSingle();
    if (error || !data) return json({ error: "Your Han account profile is not ready. Refresh and try again." }, 503);
    profile = data; staff = ["owner","co_owner","admin"].includes(profile.role);
    plan = staff ? "unlimited" : (profile.han_plan || "free");
    const { data: reward, error: rewardError } = await service.from("han_drive_backup_rewards").select("user_id").eq("user_id", authUser.id).maybeSingle();
    if (rewardError && rewardError.code !== "42P01" && rewardError.code !== "PGRST205") {
      return json({ error: "Han Drive backup rewards could not be checked. Try again later." }, 503);
    }
    driveBackupBonus = !!reward;
    limit = staff || plan === "unlimited" ? -1 : plan === "max" ? 150 : plan === "pro" ? 50 : driveBackupBonus ? 40 : 30;
  }
  let guestIpHash = "";
  if (isGuest) {
    const rawIp = req.headers.get("cf-connecting-ip");
    const pepper = Deno.env.get("HAN_GUEST_IP_PEPPER");
    if (!rawIp || !pepper) return json({ error: "Guest access is temporarily unavailable. Please sign in or try again later." }, 503);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(pepper + ":" + rawIp));
    guestIpHash = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2,"0")).join("");
  }
  if (req.method === "POST") {
    const actionBody = await req.clone().json().catch(() => ({}));
    if (actionBody.action === "claim-drive-backup") {
      if (!authUser) return json({ error: "Sign in to Han before claiming the Drive backup reward." }, 401);
      const driveFileId = typeof actionBody.driveFileId === "string" ? actionBody.driveFileId : "";
      const googleAccessToken = typeof actionBody.googleAccessToken === "string" ? actionBody.googleAccessToken : "";
      if (driveFileId.length < 5 || driveFileId.length > 256 || googleAccessToken.length < 20 || googleAccessToken.length > 4096) {
        return json({ error: "The Google Drive backup details are invalid. Upload a Han backup and retry." }, 400);
      }
      try {
        const verification = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(driveFileId) + "?fields=id,name,mimeType,appProperties", {
          headers: { Authorization: "Bearer " + googleAccessToken }
        });
        if (!verification.ok) return json({ error: "Han could not verify that Drive backup. Reconnect Drive and try again." }, 403);
        const file = await verification.json();
        if (file.id !== driveFileId || file.mimeType !== "application/json" || !String(file.name || "").startsWith("han-files-backup-") || file.appProperties?.hanBackup !== "true") {
          return json({ error: "Upload a Han-created backup to Google Drive before claiming this reward." }, 400);
        }
        const { data: claimed, error: claimError } = await service.rpc("han_claim_drive_backup_bonus", {
          p_user_id: authUser.id,
          p_drive_file_id: driveFileId
        });
        if (claimError) return json({ error: "Han could not save the Drive backup reward. Try again later." }, 503);
        return json({ claimed: claimed === true, bonusLimit: 40, messagesPer24Hours: limit < 0 ? null : (plan === "free" && claimed === true ? 40 : limit), alreadyClaimed: driveBackupBonus });
      } catch {
        return json({ error: "Han could not verify the Drive backup. Check your connection and retry." }, 502);
      }
    }
  }

  if (req.method === "GET") {
    if (isGuest) {
      const dayStart = new Date(); dayStart.setUTCHours(0,0,0,0);
      const [shared, perIp] = await Promise.all([
        service.from("han_guest_usage").select("id",{count:"exact",head:true}).gte("created_at",dayStart.toISOString()),
        service.from("han_guest_usage").select("id",{count:"exact",head:true}).eq("ip_hash",guestIpHash).gte("created_at",dayStart.toISOString())
      ]);
      if (shared.error || perIp.error) return json({error:"Guest usage tracking is not ready. The site owner must run the Han guest credits migration."},503);
      const used=shared.count||0, ipUsed=perIp.count||0;
      return json({guest:true,used:ipUsed,remaining:Math.max(0,30-ipUsed),limit:30,sharedUsed:used,sharedRemaining:Math.max(0,500-used),sharedLimit:500,window:"utc-day"});
    }
    const { count, error } = await service.from("rangers_ai_usage").select("id", { count: "exact", head: true }).eq("user_id", authUser!.id).gte("created_at", since);
    if (error) { console.error("AI usage balance lookup failed:", error); return json({ error: "Han usage tracking is not ready. The site owner must run the AI usage SQL migrations." }, 503); }
    const used = count || 0;
    return json({ used, remaining: limit < 0 ? null : Math.max(0, limit - used), limit: limit < 0 ? null : limit, unlimited: limit < 0, plan, lifetime: !!profile.han_plan_lifetime, driveBackupBonus, window: "rolling-24-hours" });
  }

  let body: { model?: string; messages?: Array<{ role: string; content: string }> };
  try { body = await req.json(); } catch { return json({ error: "Invalid request body." }, 400); }
  const modelId = typeof body.model === "string" ? body.model : "";
  if (modelId !== "zero") return json({ error: "Han zero 1.7 is the available model." }, 400);

  if (!Array.isArray(body.messages) || body.messages.length < 1 || body.messages.length > 16) return json({ error: "Send between 1 and 16 recent messages." }, 400);
  const validMessages = body.messages.every(m =>
    !!m &&
    (m.role === "user" || m.role === "assistant") &&
    typeof m.content === "string" &&
    m.content.length <= 6000
  );
  if (!validMessages) return json({ error: "A message is invalid or too long." }, 400);
  const messages = body.messages as Array<{ role: "user" | "assistant"; content: string }>;
  if (messages[messages.length - 1]?.role !== "user") return json({ error: "The latest message must be from you." }, 400);

  let guestReservation: string | null = null;
  if (isGuest) {
    const {data: reservation, error: reserveError} = await service.rpc("han_guest_reserve_credit",{p_ip_hash:guestIpHash});
    if (reserveError || !reservation?.length) return json({error:"Guest credit tracking is unavailable. Please sign in or try again later."},503);
    const slot=reservation[0];
    if (!slot.allowed) return json({error:slot.shared_used>=500?"Han Guest Mode has reached its shared daily limit of 500 credits. Sign in or try again after the UTC daily reset.":"This IP address has reached its Guest Mode limit of 30 credits today. Sign in or try again after the UTC daily reset.",guestLimit:true,sharedUsed:slot.shared_used,ipUsed:slot.ip_used,resetAt:slot.reset_at},429);
    guestReservation=slot.reservation_id;
  } else {
    const { count, error: countError } = await service.from("rangers_ai_usage").select("id", { count: "exact", head: true }).eq("user_id", authUser!.id).gte("created_at", since);
    if (countError) {
      console.error("AI usage check failed:", countError);
      return json({ error: "Han usage tracking is not ready. In Supabase SQL Editor, run the AI usage migrations from supabase/migrations." }, 503);
    }
    if (limit >= 0 && (count || 0) >= limit) return json({ error: "You have reached your Han " + plan.toUpperCase() + " limit of " + limit + " messages per 24 hours. Try again later." }, 429);
    const { error: usageError } = await service.from("rangers_ai_usage").insert({ user_id: authUser!.id, model_id: modelId });
    if (usageError) {
    console.error("Han usage record failed:", { code: usageError.code, message: usageError.message, details: usageError.details, hint: usageError.hint });
    if (usageError.code === "23514") {
      return json({ error: "Han's database update is missing. Open Supabase → SQL Editor and run supabase/migrations/20261130080000_han_model_usage_ids.sql from the GitHub repository, then retry." }, 503);
    }
    if (usageError.code === "42P01" || usageError.code === "PGRST205") {
      return json({ error: "Han's usage table is missing. Run the AI usage SQL migrations from supabase/migrations in the GitHub repository." }, 503);
    }
    return json({ error: "Han could not save usage to the database. Check the Supabase rangers_ai_usage table, its required columns, and service-role permissions." }, 503);
    }
  }

  const providerMessages = [{ role: "system", content: HAN_SYSTEM }, ...messages];
  try {
    const key = Deno.env.get("OPENROUTER_API_KEY");
    if (!key) throw new Error("Han is not configured yet. Add OPENROUTER_API_KEY to Supabase Function Secrets.");
    const reply = await callOpenAICompatible(
      "https://openrouter.ai/api/v1/chat/completions",
      key,
      Deno.env.get("HAN_MODEL") || Deno.env.get("MOIZ_MODEL") || "openrouter/free",
      providerMessages,
      { "HTTP-Referer": allowedOrigin, "X-Title": "Han - Made by Itkan Rangers" }
    );
    if (!reply.trim()) throw new Error("Han returned an empty response. Please retry.");
    return json({ reply, model: "Han zero 1.7", provider: "OpenRouter", guest: isGuest });
  } catch (error) {
    if (guestReservation) await service.rpc("han_guest_release_credit",{p_reservation_id:guestReservation});
    console.error("Han request failed:", error);
    return json({ error: error instanceof Error ? error.message : "Han could not complete the request." }, 502);
  }
});

