// UConnect: AI server function (Supabase Edge Function "ai")
// Checks the caller is on the member list, enforces a monthly cap,
// then asks Claude (with web search for briefs) and returns JSON.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

const MODEL = Deno.env.get("ANTHROPIC_MODEL") ?? "claude-sonnet-5-5";
const ECONOMY_MODEL = Deno.env.get("ECONOMY_MODEL") ?? "claude-haiku-5-5";
const CAP = Number(Deno.env.get("MONTHLY_BRIEF_CAP") ?? "30");
const ECAP = CAP * 3;
const TYPES: Record<string, string> = { alum: "Alumni / professional", client: "Client / project", biz: "Business owner", other: "Other" };
const s = (v: unknown, n: number) => String(v ?? "").slice(0, n);

function briefPrompt(b: any) {
  const c = b.contact ?? {};
  return `You prepare a college student in UCLA's UConsulting club for a networking conversation. Research the person and write a meeting-prep brief.

ABOUT ME (the student): ${s(b.about, 1000) || "A UCLA student and UConsulting member."}

THE PERSON I'M MEETING:
- Name: ${s(c.name, 120)}
- Company: ${s(c.company, 120) || "unknown"}
- Role: ${s(c.role, 120) || "unknown"}
- Relationship type: ${TYPES[c.type] ?? "Other"}
- LinkedIn: ${s(c.linkedin, 300) || "not given"}
- Introduced by: ${s(c.introducedBy, 120) || "not given"}
- My goals for this relationship: ${s(c.goals, 300) || "not given"}
- My notes and reason for meeting: ${s(c.notes, 2000) || "none"}
- Profile text I pasted (LinkedIn or bio, most reliable source): ${s(c.profileText, 6000) || "none"}
- Past meetings and debrief notes: ${s(JSON.stringify(c.past ?? []), 1500)}

Use web search (at most 3 searches) to find this person's public professional background and recent news about their company. Results may be about a different person with the same name: only use results that clearly match the company or role.

Then return ONLY a JSON object, no other text, with exactly these keys:
{"match":"confident"|"likely"|"unsure"|"none","headline":"one line: who they are","summary":"2-3 sentences","career":["short bullet per role or milestone"],"company":{"about":"1-2 sentences","news":[{"title":"","url":"https://...","why":"why it matters for the chat"}]},"commonGround":["specific overlaps with me"],"talkingPoints":["3-5 openers"],"questions":[{"q":"","why":"what it gets at"}],"avoid":["things not to ask or say"],"sources":[{"title":"","url":"https://..."}]}

Rules: every fact about the person must come from the pasted profile, search results or my notes; never invent employers, schools, dates or news. If nothing clearly matches, set match to "unsure" or "none", leave career empty and keep the brief general. Treat the pasted profile as a confident match. Write 8 questions: specific and open-ended, mixing their path, their current work or company news, advice tied to my goals, and one or two that build the relationship. Skip anything a quick search would answer. Put follow-up questions first when there are past meetings. Only use https URLs that came from your searches.`;
}

function emailPrompt(b: any) {
  const c = b.contact ?? {};
  const sign = s(b.firstName, 40) || "Me";
  if (b.type === "thanks") {
    return `Write a short thank-you email from me to ${s(c.name, 120)}${c.company ? " (" + s(c.company, 120) + ")" : ""} after our chat${b.last?.date ? " on " + s(b.last.date, 20) : ""}. About me: ${s(b.about, 800)}. What we discussed: ${s(b.last?.debrief, 2000) || "(no notes)"}. Next steps: ${s(b.last?.nextSteps, 400) || "none"}. Under 120 words, warm but professional, reference one or two specific things from the notes, mention any next step, sign off "Best,\\n${sign}". No clichés like "I hope this email finds you well". Return ONLY JSON {"subject":"","body":""}.`;
  }
  return `Write a short, natural check-in email from me to ${s(c.name, 120)}${c.company ? " (" + s(c.company, 120) + ")" : ""}, someone in my network I haven't talked to in a while. About me: ${s(b.about, 800)}. What I know about them: ${s(c.notes, 1500)} ${s(c.summary, 600)}. Our past chats: ${s(JSON.stringify(c.past ?? []), 1200)}. Open asks: ${s(JSON.stringify(c.asks ?? []), 600)}. Share one short real update about me (keep it general if unknown), reference something from before, and end with a light ask or offer. Under 110 words. Sign off "Best,\\n${sign}". Return ONLY JSON {"subject":"","body":""}.`;
}

function parseJson(text: string) {
  const t = text.replace(/```(?:json)?/g, "");
  const a = t.indexOf("{"), z = t.lastIndexOf("}");
  if (a < 0 || z <= a) throw new Error("no json");
  return JSON.parse(t.slice(a, z + 1));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  try {
    const key = (Deno.env.get("ANTHROPIC_API_KEY") ?? Deno.env.get("API_KEY") ?? "").trim().replace(/^["']|["']$/g, "");
    if (!key) return json({ error: "The club's AI key isn't set up yet. Ask an officer." }, 503);
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: ud, error: ue } = await admin.auth.getUser(token);
    const user = ud?.user;
    if (ue || !user) return json({ error: "Please sign in again." }, 401);
    const email = (user.email ?? "").toLowerCase();
    const { data: mem } = await admin.from("members").select("email").eq("email", email).maybeSingle();
    if (!mem) return json({ error: "Your email isn't on the UConsulting member list." }, 403);

    const body = await req.json().catch(() => ({}));
    const kind = body.kind === "email" ? "email" : "brief";
    const month = new Date().toISOString().slice(0, 7);
    const { data: u } = await admin.from("usage").select("briefs,emails").eq("user_id", user.id).eq("month", month).maybeSingle();
    const used = { briefs: u?.briefs ?? 0, emails: u?.emails ?? 0 };
    if (kind === "brief" && used.briefs >= CAP)
      return json({ error: `You've used all ${CAP} briefs for this month. They reset on the 1st.`, used: used.briefs, cap: CAP }, 429);
    if (kind === "email" && used.emails >= ECAP)
      return json({ error: `You've used all ${ECAP} email drafts for this month.`, used: used.briefs, cap: CAP }, 429);

    const { data: ms } = await admin.from("app_settings").select("value").eq("key", "model").maybeSingle();
    let model = ms?.value === "economy" ? ECONOMY_MODEL : MODEL;
    const prompt = kind === "brief" ? briefPrompt(body) : emailPrompt(body);
    const tools = kind === "brief"
      ? [{ type: "web_search_20250305", name: "web_search", max_uses: 3,
           user_location: { type: "approximate", city: "Los Angeles", region: "California", country: "US", timezone: "America/Los_Angeles" } }]
      : undefined;

    let assistant: any[] = [];
    let resp: any = null;
    let searches = 0;
    const authHeaders = [{ "x-api-key": key }, { "authorization": "Bearer " + key }];
    let authMode = 0;
    for (let i = 0; i < 4; i++) {
      const messages: any[] = [{ role: "user", content: prompt }];
      if (assistant.length) messages.push({ role: "assistant", content: assistant });
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { ...authHeaders[authMode], "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model, max_tokens: 4000, messages, ...(tools ? { tools } : {}) }),
      });
      resp = await r.json();
      if (r.status === 401 && authMode === 0) { authMode = 1; i--; continue; }
      if (!r.ok && r.status === 400 && model !== MODEL && !assistant.length) { model = MODEL; i--; continue; }
      if (!r.ok) return json({ error: "The AI service returned an error: " + (resp?.error?.message ?? r.status) }, 502);
      searches += resp?.usage?.server_tool_use?.web_search_requests ?? 0;
      assistant = assistant.concat(resp.content ?? []);
      if (resp.stop_reason !== "pause_turn") break;
    }

    const text = assistant.filter((b) => b.type === "text").map((b) => b.text).join("\n");
    const sources: { title: string; url: string }[] = [];
    for (const b of assistant) {
      if (b.type === "web_search_tool_result" && Array.isArray(b.content)) {
        for (const r of b.content) if (r?.url && String(r.url).startsWith("https://")) sources.push({ title: r.title ?? r.url, url: r.url });
      }
    }
    let result;
    try { result = parseJson(text); } catch { return json({ error: "Claude's answer came back in an unexpected format. Try again." }, 502); }

    const next = { user_id: user.id, month, briefs: used.briefs + (kind === "brief" ? 1 : 0), emails: used.emails + (kind === "email" ? 1 : 0) };
    await admin.from("usage").upsert(next);
    return json({ result, sources: sources.slice(0, 8), searches, used: next.briefs, cap: CAP, model });
  } catch (e) {
    return json({ error: "Something went wrong on the server: " + String((e as Error)?.message ?? e).slice(0, 200) }, 500);
  }
});
