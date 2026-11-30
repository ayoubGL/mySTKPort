import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const apiDir = resolve(here, "../../api");
const output = resolve(here, "../../../packages/shared/api.ts");
mkdirSync(dirname(output), { recursive: true });

const schema = execFileSync(
  "uv",
  [
    "run",
    "python",
    "-c",
    "import json; from app.main import app; print(json.dumps(app.openapi()))",
  ],
  { cwd: apiDir, encoding: "utf8" },
);

const tmpSchema = resolve(here, "../../../packages/shared/openapi.json");
writeFileSync(tmpSchema, schema);

execFileSync(
  "npx",
  ["openapi-typescript", tmpSchema, "-o", output],
  { cwd: resolve(here, ".."), stdio: "inherit" },
);

console.log(`Generated ${output}`);
