import dotenv from "dotenv";
dotenv.config();
import { getDb, closeDb } from "../db/db.js";
import { childLogger } from "../logging/logger.js";

const log = childLogger("migrate");

async function main() {
  const db = getDb();
  log.info("migrations applied");
  closeDb();
}

main().catch((e) => {
  log.error(e);
  process.exit(1);
});
