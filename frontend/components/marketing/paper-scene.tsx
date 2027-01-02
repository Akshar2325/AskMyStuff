"use client";

import { useLocale, useTranslations } from "next-intl";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import { type Group, MathUtils } from "three";
import { PaperStage } from "./paper-stage";
import { drawPage, type PaperTexture } from "./paper-texture";
import { pilePages } from "./pile-content";

/** Sharper than this costs a lot and shows little. */
const SHARPEST = 1.75;
/** Below about 42 frames a second the picture gets a little less sharp, so that it stays fluent. */
const SLOW = 1 / 42;
const SAMPLE = 20;

type SceneProps = {
  active: number;
  dark: boolean;
  /** True when the reader asked for less motion: shapes change without moving. */
  still: boolean;
  /** Scroll position in chapters. Read on every frame, so scrolling does not re-render React. */
  progress: () => number;
};

function Sheets({ active, dark, still, progress, pages }: SceneProps & { pages: PaperTexture[] }) {
  const [stage] = useState(() => new PaperStage(pages));
  const lean = useRef<Group>(null);
  const pace = useRef({ frames: 0, time: 0 });
  const seen = useRef(true);
  const canvas = useThree((state) => state.gl.domElement);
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

  // Nothing is drawn while nothing moves or the panel is out of sight. Scrolling and the pointer wake
  // it up.
  useEffect(() => {
    const wake = () => {
      if (seen.current) invalidate();
    };
    const sight = new IntersectionObserver(([entry]) => {
      seen.current = entry.isIntersecting;
      wake();
    });
    sight.observe(canvas);
    window.addEventListener("scroll", wake, { passive: true });
    if (!still) window.addEventListener("pointermove", wake, { passive: true });
    return () => {
      sight.disconnect();
      window.removeEventListener("scroll", wake);
      window.removeEventListener("pointermove", wake);
    };
  }, [canvas, invalidate, still]);

  useFrame((state, delta) => {
    // A longer pause is not a slow frame: nothing moved in between.
    if (delta < 0.25) {
      pace.current.time += delta;
      if (++pace.current.frames === SAMPLE) {
        const { dpr } = state.viewport;
        if (pace.current.time / SAMPLE > SLOW && dpr > 1) state.setDpr(Math.max(1, dpr - 0.375));
        pace.current = { frames: 0, time: 0 };
      }
    }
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
    if (moving && seen.current) state.invalidate();
  });

  return (
    <group ref={lean}>
      <primitive object={stage.group} />
    </group>
  );
}

/**
 * Draws the pages as soon as it is here, one at a time so that the page stays usable, and the scene
 * itself once `start` says so: setting it up keeps the graphics card busy for a moment.
 */
export default function PaperScene({
  onReady,
  start,
  ...scene
}: SceneProps & { start: boolean; onReady: () => void }) {
  const t = useTranslations("paper");
  const language = useLocale();
  const [pages, setPages] = useState<PaperTexture[] | null>(null);
  const texts = useRef(pilePages(t));
  useEffect(() => {
    let gone = false;
    const draw = async (family: string) => {
      const drawn: PaperTexture[] = [];
      for (const text of texts.current) {
        await new Promise((next) => setTimeout(next));
        if (gone) return;
        drawn.push(drawPage(text, family, language));
      }
      setPages(drawn);
    };
    // With the fonts for other scripts behind it, which the browser has already.
    const family = getComputedStyle(document.documentElement)
      .getPropertyValue("--font-file")
      .trim();
    Promise.all([400, 500].map((weight) => document.fonts.load(`${weight} 31px ${family}`)))
      .catch(() => {})
      .then(() => draw(family));
    return () => {
      gone = true;
    };
  }, [language]);
  if (!pages || !start) return null;
  const { dark } = scene;
  return (
    <Canvas
      flat
      shadows="variance"
      frameloop="demand"
      dpr={[1, SHARPEST]}
      // By default it measures its place, and draws, after every scroll, also far below the panel.
      resize={{ scroll: false }}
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
      <Sheets {...scene} pages={pages} />
    </Canvas>
  );
}
