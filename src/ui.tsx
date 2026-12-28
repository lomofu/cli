import { Box, Text, render, useInput, useStdout } from "ink";
import { useState, useEffect, useMemo } from "react";
import { Brand, motion, portrait, showArt, useClock } from "./brand";
import type { Report } from "./command";
import { version } from "../package.json";
import { createInterface } from "node:readline/promises";

export type Choice = { name: string; detail: string; extra?: boolean };
export const homeMenu = [
  {
    name: "Setup",
    detail: "Set up a new Mac",
  },
  {
    name: "Sync",
    detail: "Sync settings with GitHub",
  },
];
export const directions = [
  { name: "To GitHub", detail: "Save this Mac’s settings" },
  {
    name: "To Local",
    detail: "Restore from GitHub",
  },
];

export class Back extends Error {}
export class Quit extends Error {}
const mint = "#87ffcf";
const gold = "#ffd787";

type Props = {
  title: string;
  options: Choice[];
  multiple: boolean;
  done: (ids?: number[]) => void;
};

function useSize() {
  const { stdout } = useStdout();
  const [size, resize] = useState([stdout.columns, stdout.rows]);
  useEffect(() => {
    const update = () => resize([stdout.columns, stdout.rows]);
    stdout.on("resize", update);
    return () => {
      stdout.off("resize", update);
    };
  }, [stdout]);
  return { width: Math.min(84, size[0] || 80), height: size[1] || 24 };
}

function Picker({ title, options, multiple, done }: Props) {
  const { width, height } = useSize();
  const [position, setPosition] = useState(0);
  const [query, search] = useState<string | null>(null);
  const [chosen, setChosen] = useState(new Set<number>());
  const [expanded, expand] = useState(false);
  const [pet, setPet] = useState(0);
  const home = title === "Home";
  const banner = home && width >= 80 && height >= 20 && showArt;
  const companion = !banner && width >= 68 && height >= 13 && showArt;
  const canPet = !multiple && (banner || companion) && motion;
  const more =
    !expanded && options.some((o) => o.extra) && options.some((o) => !o.extra);
  const rows = options
    .map((o, id) => ({ ...o, id }))
    .filter(
      (x) =>
        !(more && x.extra) &&
        (x.name + " " + x.detail)
          .toLowerCase()
          .includes((query ?? "").toLowerCase()),
    );
  useInput((key, button) => {
    if (button.escape && query !== null) {
      search(null);
      setPosition(0);
    } else if (button.escape || (key === "q" && query === null)) {
      done(button.escape ? [] : undefined);
    } else if (canPet && key === " ") {
      setPet(Date.now());
    } else if (button.upArrow || button.downArrow) {
      if (rows.length)
        setPosition(
          (position + (button.upArrow ? -1 : 1) + rows.length) % rows.length,
        );
    } else if (button.return) {
      if (multiple ? !chosen.size : !rows.length) return;
      done(multiple ? [...chosen].sort((a, b) => a - b) : [rows[position].id]);
    } else if (!multiple && /^[1-9]$/.test(key) && Number(key) <= rows.length) {
      done([Number(key) - 1]);
    } else if (multiple && (key === " " || key === "*") && rows.length) {
      const ids = key === "*" ? rows.map((r) => r.id) : [rows[position].id];
      const next = new Set(chosen);
      const remove = ids.every((id) => next.has(id));
      for (const id of ids) remove ? next.delete(id) : next.add(id);
      setChosen(next);
      if (companion && motion) setPet(remove ? 0 : Date.now());
    } else if (more && key === "m" && query === null) {
      expand(true);
      setPosition(
        Math.max(
          0,
          options.findIndex((o) => o.extra),
        ),
      );
    } else if (multiple && key === "/" && query === null) {
      expand(true);
      search("");
      setPosition(0);
    } else if (query !== null) {
      if (button.backspace || button.delete) search(query.slice(0, -1) || null);
      else if (!button.ctrl && !button.meta)
        search(query + key.replace(/[^ -~]/g, ""));
      setPosition(0);
    }
  });
  const count = Math.max(1, height - (banner ? 17 : query === null ? 5 : 6));
  const start = Math.max(
    0,
    Math.min(position - Math.floor(count / 2), rows.length - count),
  );
  const labels = multiple
    ? query === null
      ? [
          "Space select",
          "* all",
          ...(more ? ["m more"] : []),
          "/ filter",
          "Enter review",
          "Esc back",
        ]
      : ["Space select", "* matches", "Enter review", "Esc clear"]
    : [
        "↑↓ move",
        "Enter select",
        ...(canPet ? ["Space pet JARVIS"] : []),
        home ? "q quit" : "Esc back",
      ];
  const footer = labels.join("   ");
  const compact = multiple
    ? query !== null
      ? "Space select  * matches  Esc clear"
      : "Space select  * all  " +
        (more ? "m more  " : "/ filter  ") +
        "↵ review"
    : "↑↓ move  ↵ select  " + (home ? "q quit" : "Esc back");
  const hint =
    [footer, compact].find((text) => text.length < width) ??
    (multiple ? "Space  *  /  Enter  Esc" : "↑↓  Enter  Esc");
  return (
    <Box width={width} flexDirection="column">
      {banner ? (
        <Brand focus={position} pet={pet} />
      ) : (
        <Box paddingX={1} justifyContent="space-between">
          <Text bold color={mint}>
            {home ? "Lomo Fu" : title}
          </Text>
          <Text dimColor>
            {rows.length > count
              ? position + 1 + "/" + rows.length + "   "
              : ""}
            {multiple ? chosen.size + " selected" : home ? "v" + version : ""}
          </Text>
        </Box>
      )}
      {query !== null && (
        <Text color={gold} wrap="truncate-start">
          {" "}
          / {query}▏
        </Text>
      )}
      <Box marginY={1} alignItems="center">
        <Box flexDirection="column" width={companion ? width - 18 : width}>
          {rows.slice(start, start + count).map((r, i) => {
            const active = start + i === position;
            const checked = chosen.has(r.id);
            const detail = !multiple || title === "Skills" || active;
            return (
              <Text key={r.id} wrap="truncate">
                <Text color={mint}>{active ? " ❯ " : "   "}</Text>
                {multiple && (
                  <Text color={checked ? mint : undefined} dimColor={!checked}>
                    {checked ? "✓  " : "○  "}
                  </Text>
                )}
                <Text bold={active} color={active ? mint : undefined}>
                  {multiple ? r.name : r.name.padEnd(home ? 9 : 13)}
                </Text>
                {detail && width > r.name.length + 20 && (
                  <Text dimColor>
                    {multiple ? "   " : ""}
                    {r.detail}
                  </Text>
                )}
              </Text>
            );
          })}
          {!rows.length && <Text dimColor> No matches</Text>}
        </Box>
        {companion && (
          <Brand
            small
            focus={
              (position - start) / Math.max(1, Math.min(rows.length, count) - 1)
            }
            pet={pet}
          />
        )}
      </Box>
      <Text dimColor wrap="truncate">
        {" "}
        {hint}
      </Text>
    </Box>
  );
}

export const output = (text: string) => {
  process.stdout.write(text + "\n");
};

const interactive = () =>
  process.stdin.isTTY && process.stdout.isTTY && process.env.TERM !== "dumb";

// We pace frames ourselves. Ink would otherwise flush a pending frame after clear().
const screenOptions = { maxFps: 0 };

function dismiss(app: ReturnType<typeof render>) {
  app.clear();
  app.unmount();
}

async function screen<T>(
  content: (done: (value?: T) => void) => React.ReactElement,
) {
  let result: T | undefined;
  const app = render(
    content((value) => {
      result = value;
      dismiss(app);
    }),
    screenOptions,
  );
  await app.waitUntilExit();
  if (result === undefined) throw new Quit();
  return result;
}

type Progress = {
  completed: number;
  total: number;
  step?: string;
  from: number;
  changed: number;
};

// Travel across the track only when the amount of work is unknown.
export function meter(width: number, now: number, progress?: Progress) {
  if (!progress) {
    const phase = (1 - Math.cos((now * Math.PI) / 950)) / 2;
    const x = Math.round((width - 5) * phase);
    return {
      left: "─".repeat(x),
      active: "╺━━━╸",
      right: "─".repeat(width - x - 5),
      focus: phase,
    };
  }
  const { completed, total, from, changed } = progress;
  const elapsed = Math.max(0, now - changed);
  const t = !now ? 1 : Math.min(1, elapsed / (completed === total ? 120 : 280));
  const amount = completed - (completed - from) * (1 - t) ** 3;
  const fraction = amount / total;
  const full = Math.floor(fraction * width);
  const active = full === width ? "" : "◆";
  return {
    left: "━".repeat(full),
    active,
    right: "─".repeat(width - full - active.length),
    focus: fraction,
  };
}

function Loading({
  label,
  cancel,
  progress,
}: {
  label: string;
  cancel: () => void;
  progress?: Progress;
}) {
  useInput((input, key) => {
    if (key.ctrl && input === "c") cancel();
  });
  const { width, height } = useSize();
  const now = useClock(40);
  const [started] = useState(Date.now);
  const seconds = Math.floor((now - started) / 1000);
  const frames = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
  const complete = progress && progress.completed === progress.total;
  const spinner = complete
    ? "✓"
    : motion
      ? frames[Math.floor(now / 85) % frames.length]
      : "·";
  const companion = showArt && width >= 54 && height >= 9;
  const room = Math.min(54, width - (companion ? 20 : 2));
  const counter = !progress
    ? ""
    : progress.step
      ? "Step " +
        Math.min(progress.completed + 1, progress.total) +
        "/" +
        progress.total
      : String(progress.completed).padStart(String(progress.total).length) +
        "/" +
        progress.total +
        " files";
  const length = room - (counter.length ? counter.length + 2 : 0);
  const track = meter(Math.max(5, length), now, progress);
  const showBar =
    height >= 6 &&
    length >= 8 &&
    !process.env.INK_SCREEN_READER &&
    (motion || progress);
  return (
    <Box width={width} paddingX={1} alignItems="center">
      {companion && (
        <Box marginRight={2}>
          <Text>
            {portrait(
              {
                small: true,
                focus: track.focus,
                pet: complete ? progress.changed : 0,
              },
              now,
            )}
          </Text>
        </Box>
      )}
      <Box flexDirection="column" width={Math.max(1, room)}>
        <Text wrap="truncate">
          <Text color={mint}>{spinner} </Text>
          {label}
          {complete ? "" : "…"}
          {seconds > 0 && (
            <Text dimColor>
              {"  "}
              {seconds}s
            </Text>
          )}
        </Text>
        {progress?.step && (
          <Text dimColor wrap="truncate">
            {"  "}
            {progress.step}
          </Text>
        )}
        {showBar ? (
          <Box marginTop={height >= 9 ? 1 : 0}>
            <Text color={progress ? mint : undefined} dimColor={!progress}>
              {track.left}
            </Text>
            <Text color={gold}>{track.active}</Text>
            <Text dimColor>{track.right}</Text>
            {counter && (
              <Text>
                {"  "}
                {counter}
              </Text>
            )}
          </Box>
        ) : (
          counter && <Text wrap="truncate">{counter}</Text>
        )}
      </Box>
    </Box>
  );
}

export async function busy<T>(
  label: string,
  action: (report: Report) => Promise<T>,
) {
  if (!interactive()) return action(() => {});
  let progress: Progress | undefined;
  const started = Date.now();
  let closed = false;
  const cancel = () => {
    if (closed) return;
    closed = true;
    dismiss(app);
  };
  const app = render(<Loading label={label} cancel={cancel} />, {
    ...screenOptions,
    exitOnCtrlC: false,
  });
  const interrupted = app.waitUntilExit().then((): never => {
    throw new Quit();
  });
  const report: Report = (completed, total, step) => {
    if (!total || closed) return;
    progress = {
      completed,
      total,
      step,
      from: progress?.completed ?? 0,
      changed: Date.now(),
    };
    app.rerender(<Loading label={label} cancel={cancel} progress={progress} />);
  };
  try {
    const result = await Promise.race([action(report), interrupted]);
    // Let a visible job land on a full bar. Fast commands and failures never wait.
    if (motion && progress && Date.now() - started > 500) {
      if (progress.completed !== progress.total)
        report(
          progress.total,
          progress.total,
          progress.step ? "Done" : undefined,
        );
      await Bun.sleep(200);
    }
    return result;
  } finally {
    cancel();
  }
}

type Page = {
  title: string;
  lines: string[];
  note?: string;
  actions?: string;
  details?: string[];
};

function wrapDetails(lines: string[], width: number) {
  const result: string[] = [];
  for (const line of lines) {
    let part = "",
      size = 0;
    for (const ch of line) {
      const cells = Bun.stringWidth(ch);
      if (size + cells > width && part) {
        result.push(part);
        part = "";
        size = 0;
      }
      part += ch;
      size += cells;
    }
    result.push(part);
  }
  return result;
}

function Question({
  question,
  page,
  done,
}: {
  question: string;
  page?: Page;
  done: (answer: string) => void;
}) {
  const { width, height } = useSize();
  const [text, setText] = useState("");
  const [scroll, scrollTo] = useState<number | null>(null);
  const details = useMemo(
    () => wrapDetails(page?.details ?? [], Math.max(1, width - 3)),
    [page, width],
  );
  const count = Math.max(1, height - 6);
  const end = Math.max(0, details.length - count);
  const start = Math.min(scroll ?? 0, end);
  useInput((input, key) => {
    if (scroll !== null) {
      if (key.escape || key.return) scrollTo(null);
      else if (key.upArrow || key.pageUp)
        scrollTo(Math.max(0, start - (key.pageUp ? count : 1)));
      else if (key.downArrow || key.pageDown || input === " ")
        scrollTo(Math.min(end, start + (key.downArrow ? 1 : count)));
      return;
    }
    if (key.escape || key.return || input.endsWith("\r")) {
      const answer = key.escape ? "" : (text + input.replace(/\r$/, "")).trim();
      if (page?.details && answer.toLowerCase() === "d") {
        setText("");
        scrollTo(0);
        return;
      }
      done(answer);
    } else if (key.backspace || key.delete) setText((t) => t.slice(0, -1));
    else if (!key.ctrl && !key.meta && /^[ -~]+$/.test(input))
      setText((t) => t + input);
  });
  if (scroll !== null)
    return (
      <Box width={width} flexDirection="column" paddingX={1}>
        <Box justifyContent="space-between">
          <Text color={mint} bold>
            Details
          </Text>
          <Text dimColor>
            {start + 1}–{Math.min(start + count, details.length)} /{" "}
            {details.length}
          </Text>
        </Box>
        <Box marginY={1} flexDirection="column">
          {details.slice(start, start + count).map((line, i) => (
            <Text wrap="truncate" key={start + i}>
              {line || " "}
            </Text>
          ))}
        </Box>
        <Text dimColor wrap="truncate">
          ↑↓ scroll Space page Esc back
        </Text>
      </Box>
    );
  return (
    <Box width={width} flexDirection="column" paddingX={1}>
      {page && (
        <>
          <Text color={mint} bold>
            {page.title}
          </Text>
          <Box marginY={height >= 12 ? 1 : 0} flexDirection="column">
            {page.lines.map((line, i) => (
              <Text key={i}>{line}</Text>
            ))}
            {page.note && <Text color={gold}>{page.note}</Text>}
          </Box>
        </>
      )}
      <Text wrap="truncate-start">
        <Text color={mint}>❯ </Text>
        <Text bold>{question} </Text>
        <Text color={mint}>{text}▏</Text>
      </Text>
      {page?.actions && <Text dimColor>{page.actions}</Text>}
    </Box>
  );
}

export async function prompt(question: string, page?: Page) {
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw Error("Confirmation requires a terminal.");
  if (interactive())
    return screen<string>((done) => (
      <Question question={question} page={page} done={done} />
    ));
  if (page)
    output([page.title, ...page.lines, page.note].filter(Boolean).join("\n"));
  const input = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    for (;;) {
      const answer = (
        await input.question(
          [question, page?.actions].filter(Boolean).join(" ") + " ",
        )
      ).trim();
      if (answer.toLowerCase() !== "d" || !page?.details) return answer;
      output(page.details.join("\n"));
    }
  } finally {
    input.close();
  }
}

export async function choose(
  title: string,
  options: Choice[],
  multiple = true,
) {
  if (!options.length) throw Error("No settings found for this operation.");
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw Error("Open Lomo in a terminal.");
  let selected: number[] | undefined;
  if (process.env.TERM === "dumb") {
    let visible = options.filter((o) => !o.extra);
    if (!visible.length) visible = options;
    const show = () =>
      output(
        title +
          "\n" +
          visible
            .map((o, i) => i + 1 + ". " + o.name + "  " + o.detail)
            .join("\n"),
      );
    show();
    const more = visible.length < options.length;
    let raw = await prompt(
      multiple
        ? "Numbers, * for all" + (more ? ", m for More" : "") + ":"
        : "Number:",
    );
    if (more && raw === "m") {
      visible = options;
      show();
      raw = await prompt("Numbers, or * for all:");
    }
    if (!raw) throw new Back();
    if (raw === "q") throw new Quit();
    selected =
      multiple && raw === "*"
        ? visible.map((_, i) => i)
        : raw.split(/[, ]+/).map((x) => Number(x) - 1);
    if (
      (!multiple && selected.length !== 1) ||
      selected.some((id) => !visible[id])
    )
      throw Error("Invalid selection.");
    selected = selected.map((id) => options.indexOf(visible[id]));
  } else {
    selected = await screen<number[]>((done) => (
      <Picker title={title} options={options} multiple={multiple} done={done} />
    ));
  }
  if (!selected.length) throw new Back();
  return [...new Set(selected)];
}
