import { childLogger } from "../logging/logger.js";
import { setToken, getToken } from "../db/tokens.js";

const log = childLogger("facebook-oauth");

const GRAPH = "https://graph.facebook.com";
const API_VERSION = "v27.0";

export function apiVersion(): string {
  return API_VERSION;
}

export function buildLoginUrl(appId: string, redirectUri: string, state: string): string {
  const scopes = ["pages_show_list", "pages_read_engagement", "pages_manage_posts"];
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    scope: scopes.join(","),
    response_type: "code",
    state,
  });
  return `https://www.facebook.com/${API_VERSION}/dialog/oauth?${params.toString()}`;
}

export async function exchangeCodeForShortLivedToken(
  appId: string,
  appSecret: string,
  code: string,
  redirectUri: string,
): Promise<string> {
  const url = `${GRAPH}/${API_VERSION}/oauth/access_token?${new URLSearchParams({
    client_id: appId,
    client_secret: appSecret,
    redirect_uri: redirectUri,
    code,
  }).toString()}`;
  const res = await fetch(url);
  const json = (await res.json()) as { access_token?: string; error?: { message: string } };
  if (!res.ok || !json.access_token) throw new Error(json.error?.message ?? "code exchange failed");
  return json.access_token;
}

export async function exchangeForLongLivedUserToken(
  appId: string,
  appSecret: string,
  shortLived: string,
): Promise<{ token: string; expiresIn: number }> {
  const url = `${GRAPH}/${API_VERSION}/oauth/access_token?${new URLSearchParams({
    grant_type: "fb_exchange_token",
    client_id: appId,
    client_secret: appSecret,
    fb_exchange_token: shortLived,
  }).toString()}`;
  const res = await fetch(url);
  const json = (await res.json()) as { access_token?: string; expires_in?: number; error?: { message: string } };
  if (!res.ok || !json.access_token) throw new Error(json.error?.message ?? "long-lived exchange failed");
  return { token: json.access_token, expiresIn: json.expires_in ?? 0 };
}

export interface PageInfo {
  id: string;
  name: string;
  accessToken: string;
  tasks: string[];
}

export async function listPages(longLivedUserToken: string): Promise<PageInfo[]> {
  const url = `${GRAPH}/${API_VERSION}/me/accounts?${new URLSearchParams({
    fields: "id,name,access_token,tasks",
    access_token: longLivedUserToken,
  }).toString()}`;
  const res = await fetch(url);
  const json = (await res.json()) as { data?: Array<{ id: string; name: string; access_token: string; tasks?: string[] }>; error?: { message: string } };
  if (!res.ok || !json.data) throw new Error(json.error?.message ?? "list pages failed");
  return json.data.map((p) => ({ id: p.id, name: p.name, accessToken: p.access_token, tasks: p.tasks ?? [] }));
}

export async function completeOAuthFlow(opts: {
  appId: string;
  appSecret: string;
  code: string;
  redirectUri: string;
  pageId?: string;
}): Promise<{ pageId: string; pageName: string }> {
  const short = await exchangeCodeForShortLivedToken(opts.appId, opts.appSecret, opts.code, opts.redirectUri);
  const { token: longUser } = await exchangeForLongLivedUserToken(opts.appId, opts.appSecret, short);
  const pages = await listPages(longUser);
  if (pages.length === 0) throw new Error("This account has no Facebook Page. Create a Page first, then connect again.");
  const page = opts.pageId ? pages.find((p) => p.id === opts.pageId) ?? pages[0] : pages[0];
  if (!page.tasks.includes("CREATE_CONTENT")) {
    throw new Error(`Page ${page.name} lacks CREATE_CONTENT task`);
  }
  setToken("facebook_user_long", longUser);
  setToken("facebook_page_id", page.id);
  setToken("facebook_page_name", page.name);
  setToken("facebook_page_token", page.accessToken);
  log.info({ pageId: page.id, pageName: page.name }, "facebook page connected");
  return { pageId: page.id, pageName: page.name };
}

export function getPageId(): string | null {
  return getToken("facebook_page_id");
}

export function getPageToken(): string | null {
  return getToken("facebook_page_token");
}

export function getPageName(): string | null {
  return getToken("facebook_page_name");
}

export function isConnected(): boolean {
  return !!getPageToken() && !!getPageId();
}

import { randomUUID } from "node:crypto";

const pendingSelections = new Map<string, { userToken: string; pages: PageInfo[] }>();

export async function startPageSelection(
  appId: string,
  appSecret: string,
  code: string,
  redirectUri: string,
): Promise<{ selectionId: string; pages: PageInfo[] }> {
  const short = await exchangeCodeForShortLivedToken(appId, appSecret, code, redirectUri);
  const { token: longUser } = await exchangeForLongLivedUserToken(appId, appSecret, short);
  const pages = await listPages(longUser);
  if (pages.length === 0) throw new Error("This account has no Facebook Page. Create a Page first, then connect again.");
  const selectionId = randomUUID();
  pendingSelections.set(selectionId, { userToken: longUser, pages });
  return { selectionId, pages };
}

export function getPendingPages(selectionId: string): PageInfo[] | null {
  return pendingSelections.get(selectionId)?.pages ?? null;
}

export function finishPageSelection(
  selectionId: string,
  pageId: string,
): { pageId: string; pageName: string } {
  const entry = pendingSelections.get(selectionId);
  if (!entry) throw new Error("No pending page selection");
  const page = entry.pages.find((p) => p.id === pageId);
  if (!page) throw new Error("Page not found in pending selection");
  if (!page.tasks.includes("CREATE_CONTENT")) {
    throw new Error(`Page ${page.name} lacks CREATE_CONTENT task`);
  }
  setToken("facebook_user_long", entry.userToken);
  setToken("facebook_page_id", page.id);
  setToken("facebook_page_name", page.name);
  setToken("facebook_page_token", page.accessToken);
  pendingSelections.delete(selectionId);
  return { pageId: page.id, pageName: page.name };
}
