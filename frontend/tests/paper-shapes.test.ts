import { expect, test } from "vitest";
import {
  blendAt,
  FORMATIONS,
  newPose,
  pointCount,
  SHEETS,
} from "@/components/marketing/paper-shapes";

test("each shape is still at its chapter and changes in between", () => {
  for (let chapter = 0; chapter < FORMATIONS.length; chapter++) {
    for (const index of [0, SHEETS - 1]) {
      const { from, to, t } = blendAt(chapter, index);
      expect(t === 0 ? from : to).toBe(chapter);
      expect([0, 1]).toContain(t);
    }
  }
  expect(blendAt(1.5, SHEETS - 1).t).toBeGreaterThan(blendAt(1.5, 0).t);
  expect(blendAt(99, 0)).toMatchObject({ from: FORMATIONS.length - 2, t: 1 });
});

test("no sheet is ever bent into a broken shape", () => {
  const points = new Float32Array(pointCount * 3);
  for (const [chapter, formation] of FORMATIONS.entries()) {
    for (let index = 0; index < SHEETS; index++) {
      for (const part of [0, 0.5, 1]) {
        const sheet = { index, lift: part, flip: part, scroll: chapter + part - 0.5 };
        const pose = newPose();
        formation.place(sheet, pose);
        formation.bend(sheet, points);
        expect(
          [...points, ...pose.position, ...pose.rotation, pose.scale].every(Number.isFinite),
        ).toBe(true);
        expect(pose.rotation.length()).toBeCloseTo(1, 3);
      }
    }
  }
});
