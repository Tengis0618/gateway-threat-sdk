// Servers for tests and demos: logging to the console is allowed here.
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import config from "@gateway/eslint-config";

export default config.createConfig(dirname(fileURLToPath(import.meta.url)), { allowConsole: true });
