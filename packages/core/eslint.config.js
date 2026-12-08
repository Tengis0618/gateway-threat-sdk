import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import config from "@gateway/eslint-config";

export default config.createConfig(dirname(fileURLToPath(import.meta.url)));
