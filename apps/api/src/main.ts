import { Logger } from "@nestjs/common";
import { bootstrap } from "./bootstrap";

const result = await bootstrap(process.env);

if (result.ok) {
  result.app.enableShutdownHooks();
} else {
  const logger = new Logger("Bootstrap");
  for (const issue of result.issues) {
    logger.error(`Invalid configuration at ${issue.path.join(".")}: ${issue.message}`);
  }
  process.exitCode = 1;
}
