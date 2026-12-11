import { realpath } from "node:fs/promises";
import path from "node:path";
import { checkRun, formatProblem } from "../lib/run-check";

async function main([command, target]: string[]) {
  if (command !== "validate" || !target) {
    console.error('Usage: npm run --silent atlas -- validate "<run folder>"');
    return 2;
  }
  // npm runs scripts in the app folder; a relative path means the folder the command was typed in.
  const directory = await realpath(path.resolve(process.env.INIT_CWD ?? process.cwd(), target)).catch(() => undefined);
  if (!directory) {
    console.error(`There is no run folder at ${target}.`);
    return 2;
  }
  const { problems, output, prose } = await checkRun(directory);
  if (!problems.length) {
    console.log(prose ? `OK. findings.json with ${prose.findings.length} finding(s) is valid.`
      : `OK. ${output!.chapters.size} chapter file(s) and book.json are valid.`);
    return 0;
  }
  for (const problem of problems) console.log(formatProblem(problem));
  console.log(`${problems.length} problem(s).`);
  return 1;
}

void main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
