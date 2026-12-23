import Fastify from "fastify";
import fs from "node:fs";
import path from "node:path";
import { childLogger } from "../logging/logger.js";
import { setToken, getToken } from "../db/tokens.js";
import { getPageId, getPageToken } from "../facebook/oauth.js";
import { enqueue, queueStats } from "../queue/queue.js";
import { generateScriptFromPrompt } from "../pipeline/script-generator.js";
import { publishReel } from "../facebook/client.js";
import * as analytics from "../analytics/index.js";
import { execFileSync } from "node:child_process";

const log = childLogger("dashboard");
const SERVER_PORT = Number(process.env.DASHBOARD_PORT ?? "4010");
const SERVER_HOST = process.env.DASHBOARD_HOST ?? "127.0.0.1";

function isDashboardConnected(): boolean {
  return !!getToken("facebook_page_token");
}

const fastify = Fastify({ logger: { level: process.env.LOG_LEVEL ?? "info" } });

// Auth check hook
fastify.addHook("preHandler", async (request: any, reply: any) => {
  const allowlist = ["/login", "/auth/process", "/auth/facebook/login", "/auth/facebook/callback"];
  if (allowlist.includes(request.url)) return;
  if (isDashboardConnected()) return;
  return reply.redirect(302, "/login");
});

// Read HTML files once at startup
const publicDir = path.join("public");
const htmlFiles: Record<string, string> = {};
const htmlPromises: Record<string, Promise<string>> = {};

function loadHtml(filename: string): Promise<string> {
  if (htmlFiles[filename]) return Promise.resolve(htmlFiles[filename]);
  const p = fs.promises.readFile(path.join(publicDir, filename), "utf8").then(
    (c) => { htmlFiles[filename] = c; return c; }
  );
  htmlPromises[filename] = p;
  return p;
}

// Serve dashboard HTML
fastify.get("/login", async (request, reply) => {
  const html = await loadHtml("dashboard/index.html");
  reply.header("Content-Type", "text/html").send(html);
});

fastify.get("/", async (request, reply) => {
  if (isDashboardConnected()) {
    const html = await loadHtml("dashboard/index.html");
    reply.header("Content-Type", "text/html").send(html);
  } else {
    reply.redirect("/login");
  }
});

// API: health check
fastify.get("/api/health", async (request, reply) => {
  const pageToken = getToken("facebook_page_token");
  const pageId = getToken("facebook_page_id");
  if (pageToken && pageId) {
    return { ok: true, pageId };
  }
  return { ok: false, reason: "not connected" };
});

// API: queue status
fastify.get("/api/queue", async (request, reply) => {
  return queueStats();
});

// API: script generate
fastify.post("/api/script/generate", async (request, reply) => {
  try {
    const prompt = (request.body as { prompt: string }).prompt;
    if (!prompt) return reply.code(400).send("Missing prompt");
    const result = await generateScriptFromPrompt(prompt, {
      systemPrompt: "You are a Kebay content scriptwriter. Output valid JSON only.",
    });
    return result;
  } catch (e: any) {
    return reply.code(500).send(`Script generation error: ${e.message}`);
  }
});

// API: publish test reel
fastify.post("/api/publish/test", async (request, reply) => {
  try {
    const body = request.body as { dryRun: boolean };
    const outDir = "data/test";
    const videoPath = path.join(outDir, "sample.mp4");
    if (!fs.existsSync(videoPath)) {
      execFileSync("ffmpeg", [
        "-y", "-f", "lavfi", "-i", "color=c=green:s=1080x1920:d=5",
        "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
        "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", videoPath,
      ]);
    }
    const res = await publishReel({
      filePath: videoPath,
      description: "Kebay test Reel (dashboard)",
      isAiGenerated: false,
      dryRun: body.dryRun,
    });
    return res;
  } catch (e: any) {
    return reply.code(500).send(`Publish error: ${e.message}`);
  }
});

// API: analytics - record a new post
fastify.post("/api/analytics/record", async (request, reply) => {
  try {
    const body = request.body as {
      postId: string;
      scriptHash: string;
      pillar: string;
      language: string;
      hook: string;
      cta: string;
      isAiGenerated: boolean;
      providerId: string;
    };
    if (!body.postId) return reply.code(400).send("Missing postId");
    analytics.recordPostAnalytics({
      postId: body.postId,
      scriptHash: body.scriptHash,
      pillar: body.pillar,
      language: body.language as "en" | "fr" | "pcm",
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

// API: analytics - get all records
fastify.get("/api/analytics", async (request, reply) => {
  try {
    const records = analytics.getAllAnalytics();
    return records;
  } catch (e: any) {
    return reply.code(500).send(`Analytics error: ${e.message}`);
  }
});

// API: analytics - get daily summary
fastify.get("/api/analytics/daily/:date", async (request, reply) => {
  try {
    const date = (request.params as { date: string }).date;
    // Validate date format YYYY-MM-DD
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (!dateRegex.test(date)) {
      return reply.code(400).send("Invalid date format, use YYYY-MM-DD");
    }
    const summary = analytics.getDailySummary(date);
    if (!summary) return { ok: false, reason: "no data for date" };
    return { ok: true, ...summary };
  } catch (e: any) {
    return reply.code(500).send(`Analytics error: ${e.message}`);
  }
});

// Start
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
