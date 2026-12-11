import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { loadLocalEnv } from "../env.ts";
import type { GenerationProviderId } from "../generation/types.ts";
import { ConversationHistory } from "./history.ts";
import { ConversationalOrchestrator } from "./orchestrator.ts";

function parseCliArgs(argv: string[]): {
  provider?: GenerationProviderId;
  debug: boolean;
} {
  let provider: GenerationProviderId | undefined;
  let debug = false;

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--provider" && argv[i + 1]) {
      provider = argv[++i] as GenerationProviderId;
    } else if (argv[i] === "--debug") {
      debug = true;
    }
  }

  return { provider, debug };
}

async function main() {
  loadLocalEnv();
  const args = parseCliArgs(process.argv.slice(2));
  const orchestrator = new ConversationalOrchestrator();
  const history = new ConversationHistory();
  const rl = readline.createInterface({ input, output });

  console.log("Raviraj Portfolio Assistant CLI (Developer Mode)");
  console.log(
    "Commands: /reset (clear history), /debug (toggle retrieval debug), /exit\n",
  );

  let debugMode = args.debug;

  try {
    while (true) {
      const line = (await rl.question("You> ")).trim();
      if (!line) continue;
      if (line === "/exit" || line === "/quit") break;
      if (line === "/reset") {
        history.clear();
        console.log("[History cleared]\n");
        continue;
      }
      if (line === "/debug") {
        debugMode = !debugMode;
        console.log(`[Debug mode: ${debugMode ? "ON" : "OFF"}]\n`);
        continue;
      }

      process.stdout.write("Assistant> ");
      let fullAnswer = "";
      let citedIds: string[] = [];

      for await (const ev of orchestrator.streamAnswer({
        query: line,
        history: history.getMessages(),
        preferredProvider: args.provider,
      })) {
        if (ev.type === "delta") {
          fullAnswer += ev.delta;
          process.stdout.write(ev.delta);
        } else if (ev.type === "citations") {
          citedIds = ev.sources.map((s) => s.id);
          if (ev.sources.length > 0) {
            console.log("\n\nSources:");
            for (const s of ev.sources) {
              console.log(`  - [${s.id}] ${s.title} (${s.url})`);
            }
          }
        } else if (ev.type === "done" && debugMode) {
          console.log(
            `\n[debug] provider=${ev.provider} model=${ev.model} fallback=${ev.fallbackUsed} latency=${ev.latencyMs}ms`,
          );
        } else if (ev.type === "error") {
          console.log(`\n[error:${ev.code}] ${ev.message}`);
        }
      }

      console.log("\n");
      if (fullAnswer.trim()) {
        history.add("user", line);
        history.add("assistant", fullAnswer, citedIds);
      }
    }
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
