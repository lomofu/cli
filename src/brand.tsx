import { version } from "../package.json";
import { Text } from "ink";
import { useState, useEffect } from "react";

const WORD = [
  "##.... ...... ......... ......   ####### ......",
  "##.... ...... ......... ......   ####### ......",
  "##.... .####. ####.###. .####.   ##..... ##..##",
  "##.... ###### ######### ######   ######. ##..##",
  "##.... ##..## ##.###.## ##..##   ######. ##..##",
  "##.... ##..## ##..#..## ##..##   ##..... ##..##",
  "###### ###### ##.....## ######   ##..... ######",
  "###### .####. ##.....## .####.   ##..... .#####",
];
const JARVIS = [
  ".........lll...........",
  ".....lllhlhhlloo.......",
  "....lhhhllllllooo......",
  "....hlllllllooolooo....",
  "..llhlllllooooooooa....",
  ".lllloooooaaakkkkaaa...",
  ".lllooooooakkaaaakaa...",
  "..loookkookaakkaaakaa..",
  ".loookwwkakakwwkaakaa..",
  "looookwwkakakwwkaakaaa.",
  "oooookddkakakddkaakaaa.",
  ".oooakddkakakddkaakaa..",
  ".ooaaakkaaakakkaakaaa..",
  "..ooaaaaaaaakkkkkkaa...",
  ".ooaaaaaaaaaaaaaakaaa..",
  "..oaaaaaaaaaaaabbkkb...",
  "..aaaaaaaaaabbbbbbkkk..",
  "....aayyybbbbbbyyyb..kk",
  ".....byyyyybbyyyyy.....",
  "......yyyyggggyyyy.....",
  "......yygbbbbbbgyy.....",
  "......gg........gg.....",
];
const ink: Record<string, number> = {
  ".": 235,
  h: 122,
  l: 50,
  o: 43,
  a: 37,
  b: 30,
  k: 233,
  d: 236,
  w: 231,
  y: 221,
  g: 214,
};

const MINI = [
  "....lhhl.....",
  "..lhhllllo...",
  ".lhllooooko..",
  ".llookkkkkko.",
  "loowkokwkaako",
  "ooookokokaako",
  ".ooaaakkkkaa.",
  "..aaaaaaaakk.",
  "...aaybayb..k",
  "....yygyy....",
];

export const showArt = !process.env.NO_COLOR && !process.env.INK_SCREEN_READER;
export const motion = !process.env.NO_MOTION && !process.env.INK_SCREEN_READER;

export function useClock(interval = 80) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!motion) return;
    const id = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(id);
  }, [interval]);
  return motion ? now : 0;
}

// Each terminal cell represents two pixels. Leave the gaps around the small sprite transparent.
function cells(top: number[], bottom: number[]) {
  let previous = "",
    line = "";
  for (let i = 0; i < top.length; i++) {
    const flip = top[i] < 0;
    const fg = flip ? bottom[i] : top[i];
    const bg = flip ? top[i] : bottom[i];
    const style =
      (fg < 0 ? "39" : "38;5;" + fg) + (bg < 0 ? ";49" : ";48;5;" + bg);
    if (previous !== style) line += "\x1b[" + style + "m";
    previous = style;
    line += top[i] === bottom[i] ? " " : flip ? "▄" : "▀";
  }
  return line + "\x1b[0m";
}

type Pose = { focus: number; pet?: number; small?: boolean };

export function portrait({ focus, pet = 0, small = false }: Pose, now: number) {
  const sprite = small ? MINI : JARVIS;
  const origin = small ? 1 : 52;
  const grid = Array.from({ length: sprite.length + 2 }, () =>
    Array<number>(small ? 16 : 76).fill(small ? -1 : 235),
  );
  const age = pet && now ? Math.max(0, now - pet) : Infinity;
  const happy = age < 740;
  const lift = happy
    ? ([0, 1, 2, 2, 1][Math.floor(age / 80)] ?? 0)
    : Number(now % 3200 > 1600);
  const blink = now % 4600;
  const closed = blink > 4240 && blink < 4410;
  const gaze = Math.round(Math.max(0, Math.min(1, focus)) * (small ? 1 : 2));
  if (!small)
    WORD.forEach((row, y) =>
      [...row].forEach((cell, x) => {
        if (cell === "#") {
          grid[y + 4][x + 3] = 30;
          grid[y + 3][x + 2] = [195, 159, 122, 86][Math.floor(y / 2)];
        }
      }),
    );
  sprite.forEach((row, y) =>
    [...row].forEach((cell, x) => {
      if (cell === ".") return;
      const dy = y + 2 - lift;
      const eyeX = x - (small ? (x < 6 ? 3 : 7) : x < 10 ? 6 : 13);
      const eyeY = y - (small ? 4 : 8);
      if (eyeX >= 0 && eyeX < 2 && eyeY >= 0 && eyeY < (small ? 2 : 4)) {
        if (happy) cell = eyeY === 0 ? "w" : "k";
        else if (closed) cell = eyeY === 1 ? "k" : "a";
        else cell = eyeY >= gaze && eyeY < gaze + (small ? 1 : 2) ? "w" : "d";
      }
      grid[dy][origin + x] = ink[cell];
    }),
  );
  if (happy) {
    const top = age < 200 ? 2 : age < 500 ? 1 : 0;
    const heart = small
      ? ["#.#", "###", ".#."]
      : [".#.#.", "#####", ".###.", "..#.."];
    heart.forEach((row, y) =>
      [...row].forEach((cell, x) => {
        if (cell === "#")
          grid[top + y][(small ? 13 : origin - 1) + x] = age > 620 ? 224 : 211;
      }),
    );
  } else if (!small) {
    for (const [x, y] of [
      [54, 1],
      [73, 4],
      [53, 18],
    ])
      grid[y][x] = [30, 43, 122, 229, 122, 43][(Math.floor(now / 180) + x) % 6];
  }
  const rows: string[] = [];
  for (let i = 0; i < grid.length; i += 2) {
    if (!small && i === 14)
      rows.push(
        "\x1b[38;5;255;48;5;235m" +
          ("  JARVIS    /    v" + version + "    macOS " + process.arch).padEnd(
            52,
          ) +
          cells(grid[i].slice(52), grid[i + 1].slice(52)),
      );
    else rows.push(cells(grid[i], grid[i + 1]));
  }
  return rows.join("\n");
}

export function Brand(props: Pose) {
  const now = useClock();
  return <Text>{portrait(props, now)}</Text>;
}
