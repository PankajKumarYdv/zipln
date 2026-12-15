import "dotenv/config";
import { app } from "./app.js";
import { connectDb } from "./config/db.js";
import { User } from "./models/User.js";
import { validateRuntimeConfig } from "./utils/runtimeConfig.js";
import dns from 'dns'; 
import path from 'node:path';
import { fileURLToPath } from 'node:url';

dns.setServers(["8.8.8.8", "8.8.4.4"]);

const PORT = Number.parseInt(process.env.PORT, 10) || 5000;

async function migrateLegacyUsers() {
  await User.collection.updateMany(
    { plan: "paid" },
    { $set: { role: "pro" }, $unset: { plan: "" } },
  );
  await User.collection.updateMany(
    { plan: "free" },
    { $set: { role: "free" }, $unset: { plan: "" } },
  );
  await User.collection.updateMany(
    { role: { $exists: false } },
    { $set: { role: "free" } },
  );
}

async function main() {
  const configErrors = validateRuntimeConfig();
  if (configErrors.length) {
    console.error(`[config] ${configErrors.join('; ')}`);
    process.exit(1);
    return;
  }
  await connectDb();
  await migrateLegacyUsers();
  app.listen(PORT, () => {
    console.log(`API listening on PORT ${PORT}`);
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
