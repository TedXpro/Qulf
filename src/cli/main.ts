import { run } from "./run.ts";
import { Terminal } from "./terminal.ts";

// Whoever reads the output may stop early, as in `qulf run a.qulf | head`.
process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code !== "EPIPE") throw error;
  process.exit(0);
});

const terminal = new Terminal();
try {
  process.exitCode = await run(process.argv.slice(2), terminal);
} finally {
  terminal.close();
}
