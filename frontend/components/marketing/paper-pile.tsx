"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { type Group, MathUtils, type Mesh, MultiplyBlending, PlaneGeometry } from "three";
import { PILE } from "./pile-content";
import { drawPage, type PaperTexture } from "./paper-texture";

const SHEET_WIDTH = 2;
const SHEET_HEIGHT = 2.83;
const SHEETS = 15;
const GAP = 0.035;
/** Where the three pages with answers sit in the pile, from the bottom. */
const SLOTS = [11, 7, 9];

/** A stable "random" number, so the pile looks the same on every visit. */
const noise = (seed: number) => {
  const value = Math.sin(seed * 127.1) * 43758.5453;
  return value - Math.floor(value);
};

/** A flat sheet with a slight curl at two corners. */
function useSheetGeometry() {
  return useMemo(() => {
    const geometry = new PlaneGeometry(SHEET_WIDTH, SHEET_HEIGHT, 14, 18);
    const position = geometry.attributes.position;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i) / (SHEET_WIDTH / 2);
      const y = position.getY(i) / (SHEET_HEIGHT / 2);
      position.setZ(i, 0.09 * Math.max(0, x * -y) ** 3 + 0.03 * Math.max(0, x * y) ** 3);
    }
    geometry.computeVertexNormals();
    return geometry;
  }, []);
}

type Pose = [x: number, y: number, z: number, rx: number, ry: number, rz: number];

const inPile = (index: number): Pose => [
  (noise(index + 1) - 0.5) * 0.34,
  (noise(index + 31) - 0.5) * 0.3,
  index * GAP,
  0,
  0,
  (noise(index + 61) - 0.5) * 0.34,
];
/** Lifted off the pile and turned toward the reader. */
const LIFTED: Pose = [-0.42, -1.3, 2.08, 0.86, 0.02, -0.36];

function Sheet({
  index,
  paper,
  lifted,
  still,
  geometry,
}: {
  index: number;
  paper: PaperTexture;
  lifted: boolean;
  still: boolean;
  geometry: PlaneGeometry;
}) {
  const group = useRef<Group>(null);
  const strokes = useRef<(Mesh | null)[]>([]);
  const progress = useRef(0);
  const ink = useRef(0);
  const rest = useMemo(() => inPile(index), [index]);

  useFrame((state, delta) => {
    const step = Math.min(delta, 0.1);
    const target = lifted ? 1 : 0;
    progress.current = still ? target : MathUtils.damp(progress.current, target, 4.2, step);
    if (Math.abs(progress.current - target) < 0.0005) progress.current = target;
    const t = progress.current;
    const { position, rotation } = group.current!;
    // Slide out sideways first, then rise, so the sheet does not cut through the pile.
    const slide = Math.sin(Math.PI * t) * 1.15;
    position.set(
      MathUtils.lerp(rest[0], LIFTED[0], t) + slide,
      MathUtils.lerp(rest[1], LIFTED[1], t),
      MathUtils.lerp(rest[2], LIFTED[2], t * t),
    );
    rotation.set(LIFTED[3] * t * t, LIFTED[4] * t, MathUtils.lerp(rest[5], LIFTED[5], t));

    // The highlighter starts once the page is nearly in place.
    const wanted = lifted && t > 0.9 ? 1 : 0;
    ink.current = still ? wanted : wanted ? Math.min(1, ink.current + step * 1.5) : 0;
    const total = paper.strokes.reduce((sum, stroke) => sum + stroke.width, 0);
    let drawn = ink.current * total;
    paper.strokes.forEach((stroke, i) => {
      const mesh = strokes.current[i]!;
      const part = MathUtils.clamp(drawn / stroke.width, 0, 1);
      drawn -= stroke.width;
      mesh.visible = part > 0;
      mesh.scale.x = Math.max(part, 0.001);
      mesh.position.x = (stroke.x + (stroke.width * part) / 2 - 0.5) * SHEET_WIDTH;
    });
    if (t !== target || ink.current !== wanted) state.invalidate();
  });

  return (
    <group ref={group}>
      <mesh geometry={geometry} castShadow receiveShadow>
        <meshStandardMaterial map={paper.texture} roughness={0.95} side={2} />
      </mesh>
      {paper.strokes.map((stroke, i) => (
        <mesh
          key={i}
          ref={(mesh) => {
            strokes.current[i] = mesh;
          }}
          visible={false}
          position={[0, (0.5 - stroke.y - stroke.height / 2) * SHEET_HEIGHT, 0.012]}
        >
          <planeGeometry args={[stroke.width * SHEET_WIDTH, stroke.height * SHEET_HEIGHT]} />
          <meshBasicMaterial
            color="#f4d35e"
            blending={MultiplyBlending}
            premultipliedAlpha
            transparent
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      ))}
    </group>
  );
}

function Pile({ active, still }: { active: number; still: boolean }) {
  const geometry = useSheetGeometry();
  const tilt = useRef<Group>(null);
  const { invalidate, gl } = useThree();
  const [papers] = useState(() => {
    const serif = getComputedStyle(document.documentElement)
      .getPropertyValue("--font-newsreader")
      .trim();
    const sharp = PILE.map((page) => drawPage(page, `${serif}, serif`));
    return { sharp, plain: sharp.map((paper) => ({ ...paper, strokes: [] })) };
  });

  useEffect(() => invalidate(), [active, invalidate]);

  // The pile leans a little toward the pointer. It only renders while something moves.
  useEffect(() => {
    if (still) return;
    const canvas = gl.domElement;
    const move = () => invalidate();
    canvas.addEventListener("pointermove", move);
    return () => canvas.removeEventListener("pointermove", move);
  }, [gl, invalidate, still]);

  useFrame((state, delta) => {
    if (still) return;
    const { rotation } = tilt.current!;
    const x = state.pointer.y * -0.05;
    const y = state.pointer.x * 0.07;
    rotation.x = MathUtils.damp(rotation.x, x, 3, Math.min(delta, 0.05));
    rotation.y = MathUtils.damp(rotation.y, y, 3, Math.min(delta, 0.05));
    if (Math.abs(rotation.x - x) + Math.abs(rotation.y - y) > 0.001) state.invalidate();
  });

  return (
    <group rotation={[-0.98, 0, 0.52]} position={[0.1, -0.62, -0.4]}>
      <group ref={tilt}>
        {Array.from({ length: SHEETS }, (_, index) => {
          const page = SLOTS.indexOf(index);
          return (
            <Sheet
              key={index}
              index={index}
              geometry={geometry}
              paper={page >= 0 ? papers.sharp[page] : papers.plain[index % PILE.length]}
              lifted={page === active}
              still={still}
            />
          );
        })}
        <mesh receiveShadow position={[0, 0, -0.03]}>
          <planeGeometry args={[24, 24]} />
          <shadowMaterial color="#0a2e0e" opacity={0.28} />
        </mesh>
      </group>
    </group>
  );
}

export default function PaperPile({
  active,
  still,
  onReady,
}: {
  active: number;
  still: boolean;
  onReady: () => void;
}) {
  const [fontReady, setFontReady] = useState(false);
  useEffect(() => {
    const serif = getComputedStyle(document.documentElement).getPropertyValue("--font-newsreader");
    Promise.all([400, 500].map((weight) => document.fonts.load(`${weight} 31px ${serif}`)))
      .catch(() => {})
      .then(() => setFontReady(true));
  }, []);
  if (!fontReady) return null;
  return (
    <Canvas
      flat
      shadows="variance"
      frameloop="demand"
      dpr={[1, 2]}
      camera={{ position: [0, 0, 7.2], fov: 34 }}
      gl={{ antialias: true, alpha: true }}
      onCreated={onReady}
      aria-hidden
    >
      <ambientLight intensity={2.35} />
      <directionalLight
        position={[-3.5, 5, 7]}
        intensity={1.15}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-4}
        shadow-camera-right={4}
        shadow-camera-top={4}
        shadow-camera-bottom={-4}
        shadow-bias={-0.0006}
        shadow-radius={9}
        shadow-blurSamples={16}
      />
      <Pile active={active} still={still} />
    </Canvas>
  );
}
