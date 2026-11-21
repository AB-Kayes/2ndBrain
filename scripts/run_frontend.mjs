import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

const rootDir = process.cwd();
loadDotEnv(path.join(rootDir, ".env"));

const mode = process.argv[2] === "start" ? "start" : "dev";
const frontendPort = process.env.FRONTEND_PORT || "3000";
const backendHost = process.env.BACKEND_HOST || "127.0.0.1";
const backendPort = process.env.BACKEND_PORT || "8001";

const nextBin = path.join(rootDir, "node_modules", "next", "dist", "bin", "next");
const child = spawn(process.execPath, [nextBin, mode, "--port", frontendPort], {
  stdio: "inherit",
  env: {
    ...process.env,
    BACKEND_HOST: backendHost,
    BACKEND_PORT: backendPort,
    FRONTEND_PORT: frontendPort,
  },
});

child.on("exit", (code) => process.exit(code ?? 0));
