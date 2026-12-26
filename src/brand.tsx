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

function cells(top: number[], bottom: number[]) {
  let previous = "",
    line = "";
  for (let i = 0; i < top.length; i++) {
    const style = top[i] + ";48;5;" + bottom[i];
    if (previous !== style) line += "\x1b[38;5;" + style + "m";
    previous = style;
    line += top[i] === bottom[i] ? " " : "▀";
  }
  return line + "\x1b[0m";
}

export function Brand({ focus }: { focus: number }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (process.env.NO_MOTION) return;
    const id = setInterval(() => setTick((t) => (t + 1) % 32), 140);
    return () => clearInterval(id);
  }, []);
  const grid = JARVIS.map(() => Array<number>(76).fill(235));
  WORD.forEach((row, y) =>
    [...row].forEach((cell, x) => {
      if (cell === "#") {
        grid[y + 4][x + 3] = 30;
        grid[y + 3][x + 2] = [195, 159, 122, 86][Math.floor(y / 2)];
      }
    }),
  );
  JARVIS.forEach((row, y) =>
    [...row].forEach((cell, x) => {
      if (y >= 7 && y <= 12 && ((x >= 5 && x <= 8) || (x >= 12 && x <= 15))) {
        if (tick === 27) cell = y === 10 ? "k" : "a";
        else if ("wd".includes(cell))
          cell = [8, 9].includes(y - Math.min(2, focus)) ? "w" : "d";
      }
      grid[y][x + 52] = ink[cell];
    }),
  );
  for (const [x, y] of [
    [54, 1],
    [73, 4],
    [53, 18],
  ])
    grid[y][x] = [30, 43, 122, 229, 122, 43][(Math.floor(tick / 2) + x) % 6];
  const rows: string[] = [];
  for (let i = 0; i < grid.length; i += 2) {
    if (i === 14)
      rows.push(
        "\x1b[38;5;255;48;5;235m" +
          ("  JARVIS    /    v" + version + "    macOS " + process.arch).padEnd(
            52,
          ) +
          cells(grid[i].slice(52), grid[i + 1].slice(52)),
      );
    else rows.push(cells(grid[i], grid[i + 1]));
  }
  return <Text>{rows.join("\n")}</Text>;
}
