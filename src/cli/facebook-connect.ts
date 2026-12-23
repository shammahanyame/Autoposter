import dotenv from "dotenv";
dotenv.config();
import { completeOAuthFlow } from "../facebook/oauth.js";
import { childLogger } from "../logging/logger.js";

const log = childLogger("fb-connect");

async function main() {
  const appId = process.env.META_APP_ID;
  const appSecret = process.env.META_APP_SECRET;
  const redirectUri = process.env.META_REDIRECT_URI ?? "http://127.0.0.1:4010/auth/facebook/callback";
  const code = process.argv[2];
  if (!appId || !appSecret) {
    console.error("Set META_APP_ID and META_APP_SECRET in .env");
    process.exit(1);
  }
  if (!code) {
    console.error("Usage: tsx src/cli/facebook-connect.ts <authorization_code>");
    process.exit(1);
  }
  const { pageId, pageName } = await completeOAuthFlow({ appId, appSecret, code, redirectUri });
  console.log(`Connected Page: ${pageName} (${pageId})`);
}

main().catch((e) => {
  log.error(e);
  process.exit(1);
});
