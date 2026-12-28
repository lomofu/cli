import { execFile } from "node:child_process";

// A named step is in progress. An unnamed count measures verified files.
export type Report = (completed: number, total: number, step?: string) => void;

// Keep child output off the interactive surface and let Ink repaint while we wait.
export function capture(
  tool: string,
  args: string[],
  cwd?: string,
  env = process.env,
  input?: string,
) {
  return new Promise<{ status: number | null; stdout: string; stderr: string }>(
    (resolve) => {
      const child = execFile(
        tool,
        args,
        { cwd, env, encoding: "utf8", maxBuffer: 8_000_000 },
        (error, stdout, stderr) => {
          const status = !error
            ? 0
            : typeof error.code === "number"
              ? error.code
              : null;
          resolve({ status, stdout, stderr });
        },
      );
      child.stdin?.on("error", () => child.kill());
      child.stdin?.end(input);
    },
  );
}
