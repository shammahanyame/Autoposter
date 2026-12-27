import Fastify from "fastify";
import fastifyCookie from "@fastify/cookie";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
dotenv.config();
import { childLogger } from "../logging/logger.js";
import { setToken, getToken } from "../db/tokens.js";
import { getPageId, getPageToken, buildLoginUrl, completeOAuthFlow, isConnected, getPageName, startPageSelection, getPendingPages, finishPageSelection } from "../facebook/oauth.js";
import { enqueue, queueStats } from "../queue/queue.js";
import { generateScriptFromPrompt, systemPrompt } from "../pipeline/script-generator.js";
import { publishReel } from "../facebook/client.js";
import { listPendingVideos, approveVideo, rejectVideo } from "../publisher/approve.js";
import { getDb } from "../db/db.js";
import * as analytics from "../analytics/index.js";
import { isPaused, setPaused } from "../scheduler/index.js";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";

const log = childLogger("dashboard");
const SERVER_PORT = Number(process.env.DASHBOARD_PORT ?? "4010");
const SERVER_HOST = process.env.DASHBOARD_HOST ?? "127.0.0.1";
const DASHBOARD_PASSWORD = process.env.DASHBOARD_PASSWORD;

const fastify = Fastify({ logger: { level: process.env.LOG_LEVEL ?? "info" } });

// Cookie support
fastify.register(fastifyCookie, { secret: process.env.TOKEN_ENCRYPTION_KEY ?? "kebay-dev-secret" });

// Parse urlencoded form bodies
fastify.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (req, body, done) => {
  done(null, body);
});

// In-memory sessions
const sessions = new Set<string>();

function isAuthed(request: any): boolean {
  if (!DASHBOARD_PASSWORD) return true;
  const sid = request.cookies?.kebay_session;
  return !!sid && sessions.has(sid);
}

const ALLOWLIST = ["/login", "/auth/facebook/login", "/auth/facebook/callback", "/api/health"];

fastify.addHook("preHandler", async (request: any, reply: any) => {
  if (ALLOWLIST.includes(request.url.split("?")[0])) return;
  if (isAuthed(request)) return;
  // redirect to login
  reply.code(302).header("Location", "/login").send();
});

// HTML loader
const publicDir = path.join("public");
const htmlFiles: Record<string, string> = {};
function loadHtmlSync(filename: string): string {
  if (htmlFiles[filename]) return htmlFiles[filename];
  const c = fs.readFileSync(path.join(publicDir, filename), "utf8");
  htmlFiles[filename] = c;
  return c;
}

// Login page
fastify.get("/login", async (request, reply) => {
  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Login</title></head><body style="font-family:sans-serif;background:#0b1f14;color:#e8f4e8;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
  <form method="POST" action="/login" style="background:#162d20;padding:2rem;border-radius:8px;">
    <h2>Kebay Dashboard Login</h2>
    <input type="password" name="password" placeholder="Password" style="padding:0.5rem;width:200px;" autofocus />
    <button type="submit" style="padding:0.5rem 1rem;">Login</button>
  </form></body></html>`;
  reply.header("Content-Type", "text/html").send(html);
});

fastify.post("/login", async (request, reply) => {
  const body = request.body as any;
  const pwd = (body?.password ?? (request.body as any)?.password) || "";
  // support form-encoded and json
  let password = "";
  if (typeof request.body === "string") {
    const params = new URLSearchParams(request.body);
    password = params.get("password") ?? "";
  } else if (request.body && typeof request.body === "object") {
    password = (request.body as any).password ?? "";
  }
  if (DASHBOARD_PASSWORD && password !== DASHBOARD_PASSWORD) {
    reply.code(401).send("Invalid password");
    return;
  }
  const sid = crypto.randomUUID();
  sessions.add(sid);
  reply.setCookie("kebay_session", sid, { path: "/", httpOnly: true });
  reply.code(302).header("Location", "/").send();
});

// Review page
fastify.get("/review", async (request, reply) => {
  const html = "<!doctype html><html><head><meta charset=\"UTF-8\"><title>Kebay Review</title></head><body style=\"font-family:sans-serif;background:#0b1f14;color:#e8f4e8;padding:1.5rem;\">" +
    "<h1>Pending Videos Review</h1><div id=\"list\">Loading...</div>" +
    "<script>" +
    "async function load() {" +
    "  const res = await fetch('/api/videos/pending');" +
    "  const data = await res.json();" +
    "  const list = document.getElementById('list');" +
    "  if (!Array.isArray(data) || data.length === 0) { list.textContent = 'No pending videos.'; return; }" +
    "  list.innerHTML = data.map(function(v) {" +
    "    return '<div style=\"background:#162d20;padding:1rem;margin:1rem 0;border-radius:8px;\">" +
    "      <div><strong>Video:</strong> ' + v.id + '</div>" +
    "      <div><strong>Status:</strong> ' + v.status + '</div>" +
    "      <div><strong>File:</strong> ' + v.file_path + '</div>" +
    "      <button onclick=\"approve(\'' + v.id + '\')\">Approve</button>" +
    "      <button onclick=\"reject(\'' + v.id + '\')\">Reject</button>" +
    "    </div>';" +
    "  }).join('');" +
    "}" +
    "async function approve(id) {" +
    "  const r = await fetch('/api/videos/' + id + '/approve', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ dryRun: true }) });" +
    "  alert(await r.text()); load();" +
    "}" +
    "async function reject(id) {" +
    "  const r = await fetch('/api/videos/' + id + '/reject', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ reason: 'rejected by owner' }) });" +
    "  alert(await r.text()); load();" +
    "}" +
    "load();" +
    "</script></body></html>";
  reply.header("Content-Type", "text/html").send(html);
});

// Home
fastify.get("/", async (request, reply) => {
  const html = loadHtmlSync("dashboard/index.html");
  reply.header("Content-Type", "text/html").send(html);
});

// Facebook OAuth
fastify.get("/auth/facebook/login", async (request, reply) => {
  const appId = process.env.META_APP_ID;
  const redirectUri = process.env.META_REDIRECT_URI ?? `http://${SERVER_HOST}:${SERVER_PORT}/auth/facebook/callback`;
  if (!appId) { reply.code(500).send("META_APP_ID not set"); return; }
  const state = crypto.randomUUID();
  reply.setCookie("oauth_state", state, { path: "/", httpOnly: true });
  const url = buildLoginUrl(appId, redirectUri, state);
  reply.code(302).header("Location", url).send();
});

fastify.get("/auth/facebook/callback", async (request, reply) => {
  const q = request.query as any;
  const code = q?.code;
  const state = q?.state;
  const cookieState = request.cookies?.oauth_state;
  if (!code) { reply.code(400).send("Missing code"); return; }
  if (state && cookieState && state !== cookieState) { reply.code(400).send("State mismatch"); return; }
  try {
    const appId = process.env.META_APP_ID!;
    const appSecret = process.env.META_APP_SECRET!;
    const redirectUri = process.env.META_REDIRECT_URI ?? `http://${SERVER_HOST}:${SERVER_PORT}/auth/facebook/callback`;
    const { selectionId, pages } = await startPageSelection(appId, appSecret, code, redirectUri);
    if (pages.length === 1) {
      finishPageSelection(selectionId, pages[0].id);
      reply.code(302).header("Location", "/").send();
      return;
    }
    reply.setCookie("kebay_page_selection", selectionId, { path: "/", httpOnly: true });
    reply.code(302).header("Location", "/auth/facebook/select-page").send();
  } catch (e: any) {
    reply.code(500).send(`OAuth error: ${e.message}`);
  }
});

fastify.get("/auth/facebook/select-page", async (request, reply) => {
  const selectionId = request.cookies?.kebay_page_selection;
  const pages = selectionId ? getPendingPages(selectionId) : null;
  if (!selectionId || !pages) {
    reply.code(400).send("No pending page selection");
    return;
  }
  const options = pages.map((p) => `<option value="${p.id}">${p.name}</option>`).join("");
  const html = `<!doctype html><html><body><h1>Choose a Facebook Page</h1><select id="pageSel">${options}</select><button id="connectBtn">Connect</button><script>document.getElementById("connectBtn").onclick=async()=>{const pageId=document.getElementById("pageSel").value;const r=await fetch("/auth/facebook/select-page",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({pageId})});if(r.ok)window.location="/";else alert(await r.text());};</script></body></html>`;
  reply.header("Content-Type", "text/html").send(html);
});

fastify.post("/auth/facebook/select-page", async (request, reply) => {
  const selectionId = request.cookies?.kebay_page_selection;
  const body = request.body as any;
  const pageId = body?.pageId;
  if (!selectionId || !pageId) { reply.code(400).send("Missing selection or page"); return; }
  try {
    finishPageSelection(selectionId, pageId);
    reply.clearCookie("kebay_page_selection", { path: "/" });
    reply.code(302).header("Location", "/").send();
  } catch (e: any) {
    reply.code(500).send(`Selection error: ${e.message}`);
  }
});

// API: health
fastify.get("/api/health", async (request, reply) => {
  const pageToken = getToken("facebook_page_token");
  const pageId = getToken("facebook_page_id");
  if (pageToken && pageId) {
    return { ok: true, pageId, pageName: getPageName() };
  }
  return { ok: false, reason: "not connected" };
});

// API: queue
fastify.get("/api/queue", async (request, reply) => {
  return queueStats();
});

// API: kill switch
fastify.get("/api/kill-switch", async (request, reply) => {
  return { isPaused: isPaused() };
});

fastify.post("/api/kill-switch", async (request, reply) => {
  const body = request.body as any;
  const paused = body?.paused ?? body?.isPaused ?? false;
  setPaused(!!paused);
  return { isPaused: isPaused() };
});

// API: script generate
fastify.post("/api/script/generate", async (request, reply) => {
  try {
    const prompt = (request.body as any)?.prompt;
    if (!prompt) return reply.code(400).send("Missing prompt");
    const result = await generateScriptFromPrompt(prompt, { systemPrompt: await systemPrompt() });
    return result;
  } catch (e: any) {
    return reply.code(500).send(`Script generation error: ${e.message}`);
  }
});

// API: publish test
fastify.post("/api/publish/test", async (request, reply) => {
  try {
    const body = request.body as any;
    const dryRun = body?.dryRun ?? true;
    const outDir = "data/test";
    fs.mkdirSync(outDir, { recursive: true });
    const videoPath = path.join(outDir, "sample.mp4");
    if (!fs.existsSync(videoPath)) {
      execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "color=c=green:s=1080x1920:d=5", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", videoPath]);
    }
    const res = await publishReel({ filePath: videoPath, description: "Kebay test Reel (dashboard)", isAiGenerated: false, dryRun });
    return res;
  } catch (e: any) {
    return reply.code(500).send(`Publish error: ${e.message}`);
  }
});

// API: list pending videos (preview)
fastify.get("/api/videos/pending", async (request, reply) => {
  try { return listPendingVideos(); } catch (e: any) { return reply.code(500).send(e?.message ?? "error"); }
});

// API: get a single video (preview metadata)
fastify.get("/api/videos/:id", async (request, reply) => {
  try {
    const id = (request.params as any).id;
    const row = getDb().prepare("SELECT * FROM videos WHERE id = ?").get(id);
    if (!row) return reply.code(404).send("not found");
    return row;
  } catch (e: any) { return reply.code(500).send(e?.message ?? "error"); }
});

// API: approve a pending video (publishes it)
fastify.post("/api/videos/:id/approve", async (request, reply) => {
  try {
    const id = (request.params as any).id;
    const body = (request.body as any) ?? {};
    const res = await approveVideo(id, { dryRun: body?.dryRun });
    return res;
  } catch (e: any) { return reply.code(500).send(e?.message ?? "error"); }
});

// API: reject a pending video
fastify.post("/api/videos/:id/reject", async (request, reply) => {
  try {
    const id = (request.params as any).id;
    const body = (request.body as any) ?? {};
    rejectVideo(id, body?.reason);
    return { ok: true };
  } catch (e: any) { return reply.code(500).send(e?.message ?? "error"); }
});

// Analytics routes (keep)
fastify.post("/api/analytics/record", async (request, reply) => {
  try {
    const body = request.body as any;
    if (!body?.postId) return reply.code(400).send("Missing postId");
    analytics.recordPostAnalytics({
      postId: body.postId,
      scriptHash: body.scriptHash,
      pillar: body.pillar,
      language: body.language,
      hook: body.hook,
      cta: body.cta,
      isAiGenerated: body.isAiGenerated,
      providerId: body.providerId,
      createdAt: Date.now(),
      lastChecked: Date.now(),
    });
    return { ok: true };
  } catch (e: any) {
    return reply.code(500).send(`Analytics error: ${e.message}`);
  }
});

fastify.get("/api/analytics", async (request, reply) => {
  try { return analytics.getAllAnalytics(); } catch (e: any) { return reply.code(500).send(`Analytics error: ${e.message}`); }
});

const start = async () => {
  try {
    await fastify.listen({ port: SERVER_PORT, host: SERVER_HOST });
    log.info(`Dashboard at http://${SERVER_HOST}:${SERVER_PORT}`);
  } catch (err) {
    log.error(err);
    process.exit(1);
  }
};

start();
