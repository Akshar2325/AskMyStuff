import {
  BackSide,
  Color,
  DoubleSide,
  FrontSide,
  Group,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  ShadowMaterial,
  Vector3,
  Vector4,
} from "three";
import {
  blendAt,
  BOOK,
  COLUMNS,
  FORMATIONS,
  HEIGHT,
  newPose,
  PILE_POSITION,
  PILE_ROTATION,
  pointCount,
  ROWS,
  SHEETS,
  WIDTH,
} from "./paper-shapes";
import type { PaperTexture } from "./paper-texture";

/** Where the readable pages sit among the sheets, in book order from the top. */
const SLOTS = [12, 10, 7, 5, 2];
const MAX_STROKES = 4;
const YELLOW = new Color("#f4d35e");

type Sheet = {
  mesh: Mesh<PlaneGeometry, MeshStandardMaterial>;
  back: MeshStandardMaterial;
  ink: { value: number };
  inkLength: number;
  lift: number;
  flip: number;
  drop: number;
  /** How its paper is bent now: the formation, and how far it is turned in the book. */
  bent: string;
};

/** The highlighter is part of the paper's own shader, so it bends with the page. */
function addHighlighter(material: MeshStandardMaterial, strokes: PaperTexture["strokes"]) {
  const ink = { value: 0 };
  const marks = Array.from({ length: MAX_STROKES }, (_, i) => {
    const stroke = strokes[i];
    return stroke
      ? new Vector4(stroke.x, 1 - stroke.y - stroke.height, stroke.width, stroke.height)
      : new Vector4();
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      ink,
      marks: { value: marks },
      yellow: { value: YELLOW },
    });
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float ink;
        uniform vec4 marks[${MAX_STROKES}];
        uniform vec3 yellow;`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        float drawn = ink;
        for (int i = 0; i < ${MAX_STROKES}; i++) {
          vec4 mark = marks[i];
          vec2 at = vMapUv - mark.xy;
          if (at.x > 0.0 && at.x < min(mark.z, drawn) && at.y > 0.0 && at.y < mark.w)
            diffuseColor.rgb *= yellow;
          drawn -= mark.z;
        }`,
      );
  };
  return { ink, inkLength: strokes.reduce((sum, stroke) => sum + stroke.width, 0) };
}

/** Seen from behind a page would be mirrored, so read its texture the other way round. */
function mirror(material: MeshStandardMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      "diffuseColor *= texture2D(map, vec2(1.0 - vMapUv.x, vMapUv.y));",
    );
  };
}

/** After its points were moved. */
function bend(geometry: PlaneGeometry) {
  geometry.attributes.position.needsUpdate = true;
  geometry.computeVertexNormals();
}

const poses = [newPose(), newPose()];
const bends = [new Float32Array(pointCount * 3), new Float32Array(pointCount * 3)];
const wall = { position: new Vector3(0, 0, -2.3), rotation: newPose().rotation };
const ground = {
  position: new Vector3(0, 0, -0.03).applyQuaternion(PILE_ROTATION).add(PILE_POSITION),
  rotation: PILE_ROTATION,
};

/** All sheets of the landing page. `update` moves them and says if anything is still moving. */
export class PaperStage {
  readonly group = new Group();
  private scroll = 0;
  private sheets: Sheet[];
  private floor = new Mesh(
    new PlaneGeometry(30, 30),
    new ShadowMaterial({ color: "#071a0c", opacity: 0.3 }),
  );

  constructor(pages: PaperTexture[]) {
    this.sheets = Array.from({ length: SHEETS }, (_, index) => {
      const slot = SLOTS.indexOf(index);
      const page = pages[slot >= 0 ? slot : index % pages.length];
      const paper = { roughness: 0.95, shadowSide: DoubleSide };
      const front = new MeshStandardMaterial({ ...paper, map: page.texture, side: FrontSide });
      const back = new MeshStandardMaterial({
        ...paper,
        map: pages[(index + 1) % pages.length].texture,
        side: BackSide,
      });
      mirror(back);
      const { ink, inkLength } = addHighlighter(front, slot >= 0 ? page.strokes : []);
      const geometry = new PlaneGeometry(WIDTH, HEIGHT, COLUMNS, ROWS);
      const mesh = new Mesh(geometry, front);
      const reverse = new Mesh(geometry, back);
      mesh.castShadow = mesh.receiveShadow = reverse.receiveShadow = true;
      mesh.frustumCulled = reverse.frustumCulled = false;
      mesh.add(reverse);
      this.group.add(mesh);
      return { mesh, back, ink, inkLength, lift: 0, flip: 0, drop: 0, bent: "" };
    });
    this.floor.receiveShadow = true;
    this.group.add(this.floor);
  }

  setTheme(dark: boolean) {
    this.floor.material.opacity = dark ? 0.55 : 0.3;
  }

  update(delta: number, target: number, active: number, still: boolean): boolean {
    const step = Math.min(delta, 0.1);
    let moving = false;
    const follow = (value: number, goal: number, speed: number) => {
      const next = still ? goal : MathUtils.damp(value, goal, speed, step);
      if (Math.abs(next - goal) < 0.0004) return goal;
      moving = true;
      return next;
    };

    this.scroll = follow(this.scroll, target, 7);
    const { scroll } = this;
    const open = SLOTS[active];

    this.sheets.forEach((sheet, index) => {
      const { mesh } = sheet;
      sheet.drop = follow(sheet.drop, 1, 7 - index * 0.32);
      sheet.lift = follow(sheet.lift, index === open ? 1 : 0, 4.2);
      // The book opens at the page with the answer, one sheet after the other.
      const turned = index > open && scroll > 0.62 + (SHEETS - 1 - index) * 0.03;
      sheet.flip = follow(sheet.flip, turned ? 1 : 0, 4.6 + (index % 4) * 0.5);

      const { from, to, t } = blendAt(scroll, index);
      const state = { index, lift: sheet.lift, flip: sheet.flip, scroll };
      const [a, b] = poses;
      const array = mesh.geometry.attributes.position.array as Float32Array;
      if (t === 0 || t === 1) {
        const shape = t ? to : from;
        FORMATIONS[shape].place(state, a);
        // Most of the time a sheet only moves. Bending it again is the expensive part.
        const bent = shape === BOOK ? `${shape}:${sheet.flip}` : `${shape}`;
        if (bent !== sheet.bent) {
          FORMATIONS[shape].bend(state, array);
          bend(mesh.geometry);
          sheet.bent = bent;
        }
      } else {
        FORMATIONS[from].place(state, a);
        FORMATIONS[to].place(state, b);
        a.position.lerp(b.position, t);
        a.position.z += Math.sin(Math.PI * t) * 0.7;
        a.rotation.slerp(b.rotation, t);
        a.scale = MathUtils.lerp(a.scale, b.scale, t);
        FORMATIONS[from].bend(state, bends[0]);
        FORMATIONS[to].bend(state, bends[1]);
        for (let i = 0; i < array.length; i++)
          array[i] = MathUtils.lerp(bends[0][i], bends[1][i], t);
        bend(mesh.geometry);
        sheet.bent = "";
      }

      // On arrival the sheets drop onto the pile.
      const above = 1 - sheet.drop;
      mesh.position.copy(a.position);
      mesh.position.y += above * 4.5;
      mesh.quaternion.copy(a.rotation);
      mesh.rotateZ(above * (index % 2 ? 1.4 : -1.1));
      mesh.scale.setScalar(a.scale);

      // Mark the answer where the page can be read: lifted, open in the book, or in front.
      const near = Math.abs(scroll - Math.round(scroll)) < 0.24;
      const readable = near && scroll < 1.24 ? true : scroll > 3.8;
      const settled = sheet.lift > 0.9 && sheet.drop > 0.95;
      const goal = index === open && readable && settled ? sheet.inkLength : 0;
      const ink = still || !goal ? goal : Math.min(goal, sheet.ink.value + step * 1.6);
      if (ink !== goal) moving = true;
      sheet.ink.value = ink;
    });

    // The surface that catches the shadows swings from a table to a wall behind the sheets.
    const upright = MathUtils.smootherstep(scroll, 0.2, 0.9);
    this.floor.position.lerpVectors(ground.position, wall.position, upright);
    this.floor.quaternion.slerpQuaternions(ground.rotation, wall.rotation, upright);
    return moving;
  }

  dispose() {
    this.sheets.forEach(({ mesh, back }) => {
      mesh.geometry.dispose();
      mesh.material.map?.dispose();
      mesh.material.dispose();
      back.dispose();
    });
    this.floor.geometry.dispose();
    this.floor.material.dispose();
  }
}
