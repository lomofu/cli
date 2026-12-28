import { expect, test } from "bun:test";
import { portrait } from "../src/brand";
import { meter } from "../src/ui";

test("JARVIS reacts to focus and petting without moving the menu", () => {
  for (const small of [true, false]) {
    const pose = { small, focus: 0 };
    const idle = portrait(pose, 1000);
    expect(portrait({ ...pose, focus: 1 }, 1000)).not.toBe(idle);
    const pet = { ...pose, pet: 1000 };
    expect(portrait(pet, 1200)).not.toBe(portrait(pose, 1200));
    expect(portrait(pet, 1800)).toBe(portrait(pose, 1800));
    expect(portrait(pet, 0)).toBe(portrait(pose, 0));
    for (const now of [1000, 1160, 1380, 1710, 2000, 4300]) {
      const rows = portrait(pet, now).split("\n");
      expect(rows).toHaveLength(small ? 6 : 12);
      expect(
        rows.every((row) => Bun.stringWidth(row) === (small ? 16 : 76)),
      ).toBe(true);
    }
  }
});

test("progress keeps its width, eases up to verified work and stops at the end", () => {
  const progress = { from: 0, completed: 2, total: 4, changed: 1000 };
  const width = 28;
  const frames = [1000, 1100, 1200, 1400].map((t) => meter(width, t, progress));
  expect(frames[0].focus).toBe(0);
  expect(frames[1].focus).toBeGreaterThan(0);
  expect(frames[2].focus).toBeLessThan(0.5);
  expect(frames[3].focus).toBe(0.5);
  expect(meter(width, 0, progress)).toEqual(frames[3]);
  const done = meter(width, 1400, { ...progress, completed: 4 });
  expect(done.left.length).toBe(width);
  expect(meter(width, 950).focus).toBeGreaterThan(meter(width, 0).focus);
  for (const frame of [...frames, done, meter(width, 950), meter(width, 0)])
    expect(Bun.stringWidth(frame.left + frame.active + frame.right)).toBe(
      width,
    );
});
