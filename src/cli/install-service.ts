import dotenv from "dotenv";
dotenv.config();
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { childLogger } from "../logging/logger.js";

const log = childLogger("install-service");

const SERVICE_NAME = "kebay-autoposter";

function defaultEntry(): string {
  return path.resolve("dist", "index.js");
}

function installService(entry: string): void {
  // No sc.exe: create a scheduled task that runs the Node app.
  // schtasks /Create /TN <name> /TR "<node> <entry>" /SC ONSTART /RL HIGHEST /F
  const taskName = SERVICE_NAME;
  const nodeBin = process.execPath;
  const tr = `"${nodeBin}" "${entry}"`;
  const args = [
    "/Create",
    "/TN", taskName,
    "/TR", tr,
    "/SC", "ONSTART",
    "/RL", "HIGHEST",
    "/F",
  ];
  execFileSync("schtasks", args, { stdio: "pipe" });
  log.info({ service: taskName, entry }, "service installed (scheduled task runs node)");
}

function removeService(): void {
  execFileSync("schtasks", ["/Delete", "/TN", SERVICE_NAME, "/F"], { stdio: "pipe" });
  log.info({ service: SERVICE_NAME }, "service removed");
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--remove")) {
    removeService();
    return;
  }
  if (args.includes("--help")) {
    console.log("Usage: npm run service:install [-- --entry <path>] [-- --remove]");
    return;
  }
  const entryIdx = args.indexOf("--entry");
  const entry = entryIdx !== -1 && args[entryIdx + 1] ? path.resolve(args[entryIdx + 1]) : defaultEntry();
  if (process.platform !== "win32") {
    console.error("install-service: schtasks is only available on Windows");
    process.exit(1);
  }
  if (!fs.existsSync(entry)) {
    console.error(`install-service: entry not found: ${entry}`);
    process.exit(1);
  }
  installService(entry);
}

main().catch((e) => {
  log.error(e);
  process.exit(1);
});
