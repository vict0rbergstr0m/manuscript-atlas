import path from "node:path";
import { hashPassword } from "../lib/auth";
import { findLocalRun, localTarget } from "../lib/local-run";
import { checkRun, formatProblem } from "../lib/run-check";
import { localFiles } from "../lib/storage/paths";

/** The password comes from a pipe, or is typed without echo. It is never an argument. */
async function readPassword() {
  if (!process.stdin.isTTY) {
    let text = "";
    for await (const chunk of process.stdin) text += chunk;
    return text.replace(/\r?\n$/, "");
  }
  process.stderr.write("Password: ");
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding("utf8");
  return new Promise<string>((resolve) => {
    let typed = "";
    process.stdin.on("data", function listen(input: string) {
      for (const character of input) {
        if (character === "\u0003") { process.stderr.write("\n"); process.exit(130); }
        if (character === "\r" || character === "\n" || character === "\u0004") {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.off("data", listen);
          process.stderr.write("\n");
          return resolve(typed);
        }
        typed = character === "\u007f" || character === "\b" ? typed.slice(0, -1) : typed + character;
      }
    });
  });
}

async function hashCommand(extra: string[]) {
  if (extra.length) {
    console.error("The password is read from stdin, never from an argument. Usage: npm run --silent atlas -- hash-password");
    return 2;
  }
  const password = await readPassword();
  if (password.length < 8) {
    console.error("Use a password of at least 8 characters.");
    return 2;
  }
  console.log(await hashPassword(password));
  return 0;
}

const usage = 'Usage: npm run --silent atlas -- validate "<run folder>" | run-path "<run ID or folder in the book folder>" [--root "<book folder>"] | hash-password';

/** Finds a run folder on this computer: where it is typed, or in the book folder once the sync has brought it. */
async function locateRun(target: string, root?: string) {
  // npm runs scripts in the app folder; a relative path means the folder the command was typed in.
  const found = await findLocalRun(target, await localTarget(process.cwd(), process.env, root), process.env.INIT_CWD ?? process.cwd());
  if ("folder" in found) return found.folder;
  console.error(`There is no run folder for ${target}.${found.tried.length ? ` Looked in: ${found.tried.join(", ")}.` : ""}`);
  console.error("If the run was just prepared in the app, wait for the sync. Set ATLAS_LOCAL_ROOT or add a root to .local/agent-target.json to name the book folder.");
  return undefined;
}

async function main([command, ...rest]: string[]) {
  if (command === "hash-password") return hashCommand(rest);
  const at = rest.indexOf("--root");
  const root = at >= 0 ? rest.splice(at, 2)[1] : undefined;
  const [target, ...extra] = rest;
  if (!["validate", "run-path"].includes(command) || !target || extra.length || (at >= 0 && !root)) {
    console.error(usage);
    return 2;
  }
  const folder = await locateRun(target, root);
  if (!folder) return 2;
  if (command === "run-path") {
    console.log(path.resolve(folder));
    return 0;
  }
  const directory = await localFiles.realPath(path.resolve(folder)).catch(() => undefined);
  if (!directory) {
    console.error(`There is no run folder at ${target}.`);
    return 2;
  }
  const { problems, output, prose, places } = await checkRun(directory);
  if (!problems.length) {
    console.log(prose ? `OK. findings.json with ${prose.findings.length} finding(s) is valid.`
      : places ? `OK. places.json with ${places.locations.length} place proposal(s), ${places.merges.length} merge(s) and ${places.removals.length} removal(s) is valid.`
      : `OK. ${output!.chapters.size} chapter file(s) and book.json are valid.`);
    return 0;
  }
  for (const problem of problems) console.log(formatProblem(problem));
  console.log(`${problems.length} problem(s).`);
  return 1;
}

void main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
