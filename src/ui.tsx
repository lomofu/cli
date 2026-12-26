import { Box, Text, render, useInput, useApp, useStdout } from "ink";
import { useState, useEffect } from "react";
import { Brand } from "./brand";
import { version } from "../package.json";
import { createInterface } from "node:readline/promises";

export type Choice = { name: string; detail: string; extra?: boolean };
export const homeMenu = [
  {
    name: "Setup",
    detail: "Install developer tools and restore settings on a new Mac",
  },
  {
    name: "Sync",
    detail: "Move selected settings between this Mac and GitHub",
  },
];
export const directions = [
  { name: "To GitHub", detail: "Save a private snapshot from this Mac" },
  {
    name: "To Local",
    detail: "Back up this Mac and apply settings from GitHub",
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
  done: (ids: number[]) => void;
};

function Picker({ title, options, multiple, done }: Props) {
  const { exit } = useApp();
  const { stdout } = useStdout();
  const [position, setPosition] = useState(0);
  const [query, search] = useState<string | null>(null);
  const [chosen, setChosen] = useState(new Set<number>());
  const [expanded, expand] = useState(false);
  const [size, resize] = useState([stdout.columns, stdout.rows]);
  useEffect(() => {
    const update = () => resize([stdout.columns, stdout.rows]);
    stdout.on("resize", update);
    return () => {
      stdout.off("resize", update);
    };
  }, [stdout]);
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
      if (button.escape) done([]);
      exit();
    } else if (button.upArrow || button.downArrow) {
      if (rows.length)
        setPosition(
          (position + (button.upArrow ? -1 : 1) + rows.length) % rows.length,
        );
    } else if (button.return) {
      if (multiple ? !chosen.size : !rows.length) return;
      done(multiple ? [...chosen].sort((a, b) => a - b) : [rows[position].id]);
      exit();
    } else if (!multiple && /^[1-9]$/.test(key) && Number(key) <= rows.length) {
      done([Number(key) - 1]);
      exit();
    } else if (multiple && (key === " " || key === "*") && rows.length) {
      const ids = key === "*" ? rows.map((r) => r.id) : [rows[position].id];
      const next = new Set(chosen);
      const remove = ids.every((id) => next.has(id));
      for (const id of ids) remove ? next.delete(id) : next.add(id);
      setChosen(next);
    } else if (more && key === "m" && query === null) {
      expand(true);
      setPosition(rows.length);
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
  const width = Math.min(80, size[0] || 80);
  const dashboard = title === "Home";
  const show =
    dashboard &&
    width >= 80 &&
    size[1] >= 20 &&
    !process.env.NO_COLOR &&
    !process.env.INK_SCREEN_READER;
  const count = Math.max(1, (size[1] || 24) - 8);
  const start = Math.max(
    0,
    Math.min(position - Math.floor(count / 2), rows.length - count),
  );
  const hint = multiple
    ? query !== null
      ? "Space select   * matches   Esc clear   Enter review"
      : "Space select   * all   " +
        (more ? "m More   " : "") +
        (width >= 64 ? "/ filter   " : "") +
        "Enter review   Esc back"
    : "↑↓ move     Enter choose     " + (dashboard ? "q quit" : "Esc back");
  const question = dashboard
    ? "What would you like to do?"
    : title === "Sync"
      ? "Where should the settings go?"
      : title === "Skills"
        ? "Which skills should move?"
        : "Which settings should move?";
  return (
    <Box width={width} flexDirection="column">
      {show ? (
        <Box justifyContent="center">
          <Brand focus={rows[position]?.id ?? 0} />
        </Box>
      ) : (
        <Box paddingX={1} justifyContent="space-between">
          <Text bold color={mint}>
            ◆ Lomo Fu{!dashboard && <Text> / {title}</Text>}
          </Text>
          <Text color={gold}>
            {multiple ? chosen.size + " selected" : "v" + version}
          </Text>
        </Box>
      )}
      <Box marginY={1} paddingX={2}>
        <Text color={gold} bold>
          {show ? "" : "JARVIS "}
        </Text>
        <Text color={mint}>❯ </Text>
        <Text wrap="truncate">
          {query === null ? question : "Filter  " + query + "▏"}
        </Text>
      </Box>
      {rows.slice(start, start + count).map((r, i) => {
        const active = i + start === position;
        const marker = multiple ? (chosen.has(r.id) ? "[✓] " : "[ ] ") : "";
        const label = (marker + r.name).padEnd(multiple ? 26 : 14);
        const room = Math.max(0, width - 6 - label.length);
        const detail =
          room < 12
            ? ""
            : r.detail.length <= room
              ? r.detail
              : r.detail.slice(0, room - 1) + "…";
        return (
          <Text
            key={r.id}
            wrap="truncate"
            backgroundColor={active ? "#005f5f" : undefined}
          >
            <Text color={mint}>{active ? "  ❯ " : "    "}</Text>
            <Text bold={active} color={active ? "white" : undefined}>
              {label}
            </Text>
            <Text color={active ? "white" : "#a8a8a8"}>
              {detail.padEnd(room) + "  "}
            </Text>
          </Text>
        );
      })}
      {!rows.length && (
        <Text color={gold}> No matches. Press Esc to reset.</Text>
      )}
      <Box marginTop={1} paddingX={2}>
        <Text dimColor>{hint}</Text>
      </Box>
    </Box>
  );
}

export const output = (text: string) => {
  process.stdout.write(text + "\n");
};

function Question({
  question,
  done,
}: {
  question: string;
  done: (text: string) => void;
}) {
  const { exit } = useApp();
  const [text, setText] = useState("");
  useInput((input, key) => {
    if (key.escape || key.return || input.endsWith("\r")) {
      done(key.escape ? "" : text + input.replace(/\r$/, ""));
      exit();
    } else if (key.backspace || key.delete) setText(text.slice(0, -1));
    else if (!key.ctrl && !key.meta && /^[ -~]+$/.test(input))
      setText((previous) => previous + input);
  });
  return (
    <Text>
      {question}{" "}
      <Text color={mint} bold>
        {text}▏
      </Text>
    </Text>
  );
}

async function screen(element: React.ReactElement) {
  const app = render(element);
  try {
    await app.waitUntilExit();
  } finally {
    app.clear();
    app.cleanup();
  }
}

export async function prompt(question: string) {
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw Error("Confirmation requires a terminal.");
  if (process.env.TERM !== "dumb") {
    let answer = "";
    await screen(
      <Question
        question={question}
        done={(s) => {
          answer = s;
        }}
      />,
    );
    return answer;
  }
  const input = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    return (await input.question(question + " ")).trim();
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
    await screen(
      <Picker
        title={title}
        options={options}
        multiple={multiple}
        done={(ids) => {
          selected = ids;
        }}
      />,
    );
  }
  if (!selected) throw new Quit();
  if (!selected.length) throw new Back();
  return [...new Set(selected)];
}
