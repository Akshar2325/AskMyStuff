"use client";

import { useLocale, useTranslations } from "next-intl";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import { type Group, MathUtils } from "three";
import { PaperStage } from "./paper-stage";
import { type PilePage, pilePages } from "./pile-content";

type SceneProps = {
  active: number;
  dark: boolean;
  /** True when the reader asked for less motion: shapes change without moving. */
  still: boolean;
  /** Scroll position in chapters. Read on every frame, so scrolling does not re-render React. */
  progress: () => number;
};

function Sheets({
  active,
  dark,
  still,
  progress,
  texts,
  language,
  serif,
}: SceneProps & { texts: PilePage[]; language: string; serif: string }) {
  const [stage] = useState(() => new PaperStage(texts, language, serif));
  const lean = useRef<Group>(null);
  const invalidate = useThree((state) => state.invalidate);
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);

  useEffect(() => () => stage.dispose(), [stage]);
  useEffect(() => {
    stage.setTheme(dark);
    invalidate();
  }, [stage, dark, invalidate]);
  useEffect(() => invalidate(), [active, still, invalidate]);
  // Step back on a narrow panel, so the shapes always fit its width.
  useEffect(() => {
    camera.position.setZ(7.4 * Math.max(1, (size.height / size.width) * 0.92));
    invalidate();
  }, [camera, size, invalidate]);

  // Nothing is drawn while nothing moves. Scrolling and the pointer wake it up.
  useEffect(() => {
    const wake = () => invalidate();
    window.addEventListener("scroll", wake, { passive: true });
    if (!still) window.addEventListener("pointermove", wake, { passive: true });
    return () => {
      window.removeEventListener("scroll", wake);
      window.removeEventListener("pointermove", wake);
    };
  }, [invalidate, still]);

  useFrame((state, delta) => {
    const scroll = progress();
    let moving = stage.update(delta, still ? Math.round(scroll) : scroll, active, still);
    if (!still) {
      const { rotation } = lean.current!;
      const step = Math.min(delta, 0.05);
      const x = state.pointer.y * -0.07;
      const y = state.pointer.x * 0.12;
      rotation.x = MathUtils.damp(rotation.x, x, 3, step);
      rotation.y = MathUtils.damp(rotation.y, y, 3, step);
      if (Math.abs(rotation.x - x) + Math.abs(rotation.y - y) > 0.001) moving = true;
    }
    if (moving) state.invalidate();
  });

  return (
    <group ref={lean}>
      <primitive object={stage.group} />
    </group>
  );
}

export default function PaperScene({ onReady, ...scene }: SceneProps & { onReady: () => void }) {
  const t = useTranslations("paper");
  const language = useLocale();
  const [serif, setSerif] = useState<string | null>(null);
  useEffect(() => {
    // With the fonts for other scripts behind it, which the browser has already.
    const family = getComputedStyle(document.documentElement)
      .getPropertyValue("--font-file")
      .trim();
    Promise.all([400, 500].map((weight) => document.fonts.load(`${weight} 31px ${family}`)))
      .catch(() => {})
      .then(() => setSerif(family));
  }, []);
  if (!serif) return null;
  const { dark } = scene;
  return (
    <Canvas
      flat
      shadows="variance"
      frameloop="demand"
      dpr={[1, 1.75]}
      camera={{ position: [0, 0, 7.4], fov: 34 }}
      gl={{ antialias: true, alpha: true }}
      onCreated={onReady}
      aria-hidden
    >
      {/* Daylight in the light theme, a warm desk lamp in the dark one. */}
      <ambientLight intensity={dark ? 1.25 : 2.3} color={dark ? "#b9c6e4" : "#ffffff"} />
      <directionalLight
        position={[-3.5, 5, 7]}
        intensity={dark ? 2.1 : 1.2}
        color={dark ? "#ffe3b8" : "#ffffff"}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-5}
        shadow-camera-right={5}
        shadow-camera-top={5}
        shadow-camera-bottom={-5}
        shadow-bias={-0.0008}
        shadow-radius={7}
        shadow-blurSamples={12}
      />
      <Sheets {...scene} texts={pilePages(t)} language={language} serif={serif} />
    </Canvas>
  );
}
