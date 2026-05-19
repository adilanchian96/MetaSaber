"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import type { CSSProperties, MutableRefObject, RefObject } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BufferAttribute, BufferGeometry, Shape, ShapeGeometry, Vector3 } from "three";
import type { Group as ThreeGroup, MeshBasicMaterial as ThreeMeshBasicMaterial } from "three";

type LaneId = "up" | "right" | "down" | "left";

type Lane = {
  id: LaneId;
  label: string;
  glyph: string;
  color: string;
  dimColor: string;
  vector: [number, number, number];
  angle: number;
};

type Note = {
  id: number;
  lane: LaneId;
  hitAt: number;
  judged?: "perfect" | "good" | "miss";
  judgedAt?: number;
};

type HudState = {
  score: number;
  combo: number;
  streak: number;
  health: number;
  hits: number;
  attempts: number;
  judgement: string;
  gain: number;
};

const LANES: Lane[] = [
  {
    id: "up",
    label: "UP",
    glyph: "↑",
    color: "#ff405a",
    dimColor: "#5d1123",
    vector: [0, 1, 0],
    angle: 0,
  },
  {
    id: "right",
    label: "RIGHT",
    glyph: "→",
    color: "#16d9ff",
    dimColor: "#074e68",
    vector: [1, 0, 0],
    angle: -Math.PI / 2,
  },
  {
    id: "down",
    label: "DOWN",
    glyph: "↓",
    color: "#ffc400",
    dimColor: "#6a4600",
    vector: [0, -1, 0],
    angle: Math.PI,
  },
  {
    id: "left",
    label: "LEFT",
    glyph: "←",
    color: "#d946ff",
    dimColor: "#4c1260",
    vector: [-1, 0, 0],
    angle: Math.PI / 2,
  },
];

const laneById = new Map(LANES.map((lane) => [lane.id, lane]));
const spawnDistance = 7.1;
const travelTime = 2.65;
const hitWindow = 0.24;
const missWindow = 0.28;
const songLength = 168;
const chartStartDelay = 1.2;

function makeChart() {
  const pattern: LaneId[] = [
    "up",
    "left",
    "right",
    "down",
    "left",
    "up",
    "down",
    "right",
    "up",
    "right",
    "left",
    "down",
  ];

  return Array.from({ length: 72 }, (_, index) => ({
    id: index + 1,
    lane: pattern[index % pattern.length],
    hitAt: chartStartDelay + index * 0.86 + (index % 8 === 7 ? 0.2 : 0),
  }));
}

function laneTrackRotation(laneId: LaneId) {
  switch (laneId) {
    case "right":
      return Math.PI;
    case "up":
      return -Math.PI / 2;
    case "down":
      return Math.PI / 2;
    case "left":
    default:
      return 0;
  }
}

function formatScore(score: number) {
  return score.toLocaleString("en-US").padStart(7, "0");
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

export default function MetaSaberGame() {
  const [notes, setNotes] = useState<Note[]>(() => makeChart());
  const [hud, setHud] = useState<HudState>({
    score: 0,
    combo: 0,
    streak: 0,
    health: 5,
    hits: 0,
    attempts: 0,
    judgement: "READY",
    gain: 0,
  });
  const [pulse, setPulse] = useState<Record<LaneId, number>>({
    up: 0,
    right: 0,
    down: 0,
    left: 0,
  });
  const [progress, setProgress] = useState(0);
  const [gameTime, setGameTime] = useState(0);

  const startTimeRef = useRef(0);
  const judgedRef = useRef(new Set<number>());
  const hudRef = useRef(hud);

  useEffect(() => {
    startTimeRef.current = performance.now() / 1000;
    const progressTimer = window.setInterval(() => {
      const nextTime = performance.now() / 1000 - startTimeRef.current;
      setGameTime(nextTime);
      setProgress(Math.min(100, (nextTime / songLength) * 100));
    }, 180);

    return () => window.clearInterval(progressTimer);
  }, []);

  useEffect(() => {
    hudRef.current = hud;
  }, [hud]);

  const registerJudgement = useCallback(
    (laneId: LaneId, noteId: number | null, judgement: HudState["judgement"], delta: number) => {
      const isHit = noteId !== null;
      const perfect = judgement === "PERFECT";
      const points = isHit ? (perfect ? 1200 : 760) + hudRef.current.combo * 14 : 0;

      if (noteId !== null) {
        judgedRef.current.add(noteId);
        setNotes((current) =>
          current.map((note) =>
            note.id === noteId
              ? {
                  ...note,
                  judged: perfect ? "perfect" : "good",
                  judgedAt: performance.now() / 1000 - startTimeRef.current,
                }
              : note,
          ),
        );
      }

      setPulse((current) => ({ ...current, [laneId]: performance.now() }));
      setHud((current) => ({
        score: current.score + points,
        combo: isHit ? current.combo + 1 : 0,
        streak: isHit ? current.streak + 1 : 0,
        health: isHit ? Math.min(5, current.health + (perfect && current.combo % 8 === 7 ? 1 : 0)) : Math.max(0, current.health - 1),
        hits: current.hits + (isHit ? 1 : 0),
        attempts: current.attempts + 1,
        judgement,
        gain: isHit ? points : -Math.round(Math.abs(delta) * 1000),
      }));
    },
    [],
  );

  const handleLanePress = useCallback(
    (laneId: LaneId) => {
      const now = performance.now() / 1000 - startTimeRef.current;
      let nearest: Note | undefined;
      let nearestDelta = Number.POSITIVE_INFINITY;

      for (const note of notes) {
        if (note.lane !== laneId || judgedRef.current.has(note.id) || note.judged) {
          continue;
        }

        const delta = Math.abs(note.hitAt - now);
        if (delta < nearestDelta) {
          nearest = note;
          nearestDelta = delta;
        }
      }

      if (nearest && nearestDelta <= hitWindow) {
        registerJudgement(laneId, nearest.id, nearestDelta <= 0.095 ? "PERFECT" : "GOOD", nearest.hitAt - now);
        return;
      }

      registerJudgement(laneId, null, "MISS", nearest ? nearest.hitAt - now : 0);
    },
    [notes, registerJudgement],
  );

  const registerMiss = useCallback((note: Note) => {
    judgedRef.current.add(note.id);
    setNotes((current) =>
      current.map((item) =>
        item.id === note.id
          ? {
              ...item,
              judged: "miss",
              judgedAt: performance.now() / 1000 - startTimeRef.current,
            }
          : item,
      ),
    );
    setHud((current) => ({
      ...current,
      combo: 0,
      health: Math.max(0, current.health - 1),
      attempts: current.attempts + 1,
      judgement: "MISS",
      gain: -250,
    }));
  }, []);

  useEffect(() => {
    const keyToLane: Record<string, LaneId> = {
      ArrowUp: "up",
      w: "up",
      W: "up",
      ArrowRight: "right",
      d: "right",
      D: "right",
      ArrowDown: "down",
      s: "down",
      S: "down",
      ArrowLeft: "left",
      a: "left",
      A: "left",
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      const laneId = keyToLane[event.key];
      if (!laneId || event.repeat) {
        return;
      }

      event.preventDefault();
      handleLanePress(laneId);
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleLanePress]);

  const accuracy = hud.attempts === 0 ? 100 : Math.round((hud.hits / hud.attempts) * 1000) / 10;
  const visibleNotes = useMemo(
    () => notes.filter((note) => note.hitAt - gameTime <= travelTime + 0.35 && gameTime - note.hitAt <= 0.8),
    [gameTime, notes],
  );

  return (
    <main className="game-shell">
      <div className="scanlines" />
      <div className="hud-frame" aria-hidden="true" />

      <section className="game-stage" aria-label="MetaSaber rhythm game prototype">
        <Canvas
          orthographic
          dpr={[0.8, 1.15]}
          camera={{ position: [0, 0, 20], zoom: 66, near: 0.1, far: 80 }}
          gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
        >
          <color attach="background" args={["#03040b"]} />
          <MetaSaberScene notes={visibleNotes} allNotes={notes} pulse={pulse} startTimeRef={startTimeRef} onMiss={registerMiss} />
        </Canvas>
      </section>

      <section className="hud hud-top-left" aria-label="Score">
        <p>SCORE</p>
        <strong>{formatScore(hud.score)}</strong>
        <span className={hud.gain >= 0 ? "gain good" : "gain bad"}>
          {hud.gain >= 0 ? "+" : ""}
          {hud.gain.toLocaleString("en-US")}
        </span>
      </section>

      <section className="hud hud-top-right" aria-label="Combo">
        <p>COMBO</p>
        <strong>{hud.combo}</strong>
        <span>{hud.judgement}</span>
      </section>

      <section className="hud hud-bottom-left" aria-label="Performance">
        <p>STREAK</p>
        <strong>{hud.streak}</strong>
        <div className="meter" style={{ "--fill": `${Math.min(100, (hud.streak % 32) * 3.125)}%` } as CSSProperties} />
        <p>ACCURACY</p>
        <strong>{accuracy}%</strong>
      </section>

      <section className="hud hud-bottom-right" aria-label="Health">
        <p>HEALTH</p>
        <div className="health-row">
          {Array.from({ length: 5 }, (_, index) => (
            <span key={index} className={index < hud.health ? "heart live" : "heart"} />
          ))}
        </div>
        <div className="bars">
          {Array.from({ length: 22 }, (_, index) => (
            <span key={index} className={index < hud.health * 4 ? "on" : ""} />
          ))}
        </div>
      </section>

      <div className="songbar" aria-label="Song progress">
        <span>01:24</span>
        <div>
          <i style={{ width: `${progress}%` }} />
        </div>
        <span>02:48</span>
        <strong>NEON PULSE</strong>
        <em>EXPERT</em>
      </div>

      <div className="dpad" aria-label="D-pad controls">
        {LANES.map((lane) => (
          <button
            key={lane.id}
            type="button"
            aria-label={`Hit ${lane.label}`}
            onPointerDown={() => handleLanePress(lane.id)}
            style={{ "--lane-color": lane.color } as CSSProperties}
          >
            {lane.glyph}
          </button>
        ))}
      </div>
    </main>
  );
}

function MetaSaberScene({
  notes,
  allNotes,
  pulse,
  startTimeRef,
  onMiss,
}: {
  notes: Note[];
  allNotes: Note[];
  pulse: Record<LaneId, number>;
  startTimeRef: MutableRefObject<number>;
  onMiss: (note: Note) => void;
}) {
  const missedRef = useRef(new Set<number>());
  const beatRef = useRef<ThreeGroup>(null);
  const gridRef = useRef<ThreeGroup>(null);

  useFrame(({ clock }) => {
    const now = performance.now() / 1000 - startTimeRef.current;

    if (beatRef.current) {
      const beat = 1 + Math.max(0, Math.sin(clock.elapsedTime * Math.PI * 2.6)) * 0.035;
      beatRef.current.scale.setScalar(beat);
    }

    if (gridRef.current) {
      gridRef.current.rotation.z = Math.sin(clock.elapsedTime * 0.18) * 0.025;
    }

    for (const note of allNotes) {
      if (!note.judged && !missedRef.current.has(note.id) && now - note.hitAt > missWindow) {
        missedRef.current.add(note.id);
        onMiss(note);
      }
    }
  });

  return (
    <>
      <ambientLight intensity={0.35} />
      <group ref={gridRef}>
        <Starfield />
        <RadialGrid />
      </group>
      <group ref={beatRef}>
        <CenterRing />
      </group>
      <LaneSystem pulse={pulse} />
      <group>
        {notes.map((note) => (
          <NoteBlock key={note.id} note={note} startTimeRef={startTimeRef} />
        ))}
      </group>
      <CenterReticle />
    </>
  );
}

function LaneSystem({ pulse }: { pulse: Record<LaneId, number> }) {
  return (
    <group>
      {LANES.map((lane) => (
        <LaneStrip key={lane.id} lane={lane} pulse={pulse[lane.id]} />
      ))}
    </group>
  );
}

function LaneStrip({ lane, pulse }: { lane: Lane; pulse: number }) {
  const groupRef = useRef<ThreeGroup>(null);
  const materialRef = useRef<ThreeMeshBasicMaterial>(null);
  const glowRef = useRef<ThreeMeshBasicMaterial>(null);
  const vector = new Vector3(...lane.vector);
  const trackRotation = laneTrackRotation(lane.id);

  useFrame(() => {
    const age = (performance.now() - pulse) / 260;
    const kick = pulse ? Math.max(0, 1 - age) : 0;

    if (groupRef.current) {
      groupRef.current.scale.setScalar(1 + kick * 0.035);
    }

    if (materialRef.current) {
      materialRef.current.opacity = 0.34 + kick * 0.45;
    }

    if (glowRef.current) {
      glowRef.current.opacity = 0.12 + kick * 0.22;
    }
  });

  return (
    <group ref={groupRef} rotation={[0, 0, trackRotation]} position={[vector.x * (spawnDistance / 2), vector.y * (spawnDistance / 2), -1]}>
      <mesh>
        <planeGeometry args={[spawnDistance, 0.08]} />
        <meshBasicMaterial ref={materialRef} color={lane.color} transparent opacity={0.38} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0, -0.05]}>
        <planeGeometry args={[spawnDistance, 0.74]} />
        <meshBasicMaterial ref={glowRef} color={lane.color} transparent opacity={0.12} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0, -0.08]}>
        <planeGeometry args={[spawnDistance, 1.16]} />
        <meshBasicMaterial color={lane.dimColor} transparent opacity={0.18} depthWrite={false} toneMapped={false} />
      </mesh>
      {Array.from({ length: 9 }, (_, index) => (
        <Chevron key={index} color={lane.color} x={-3.08 + index * 0.62} />
      ))}
      {Array.from({ length: 8 }, (_, index) => (
        <mesh key={`trace-${index}`} position={[-3.28 + index * 0.92, 0.38 + (index % 2) * 0.16, -0.1]}>
          <planeGeometry args={[0.7, 0.025]} />
          <meshBasicMaterial color={lane.color} transparent opacity={0.24 - index * 0.018} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

function Chevron({ color, x }: { color: string; x: number }) {
  const shape = useMemo(() => {
    const chevron = new Shape();
    chevron.moveTo(-0.12, 0.14);
    chevron.lineTo(0.08, 0);
    chevron.lineTo(-0.12, -0.14);
    chevron.lineTo(0.02, -0.14);
    chevron.lineTo(0.24, 0);
    chevron.lineTo(0.02, 0.14);
    chevron.closePath();
    return new ShapeGeometry(chevron);
  }, []);

  return (
    <mesh geometry={shape} position={[x, 0, 0.05]}>
      <meshBasicMaterial color={color} transparent opacity={0.72} toneMapped={false} />
    </mesh>
  );
}

function NoteBlock({ note, startTimeRef }: { note: Note; startTimeRef: MutableRefObject<number> }) {
  const groupRef = useRef<ThreeGroup>(null);
  const bodyRef = useRef<ThreeMeshBasicMaterial>(null);
  const glowRef = useRef<ThreeMeshBasicMaterial>(null);
  const lane = laneById.get(note.lane) ?? LANES[0];
  const vector = useMemo(() => new Vector3(...lane.vector), [lane.vector]);

  useFrame(() => {
    if (!groupRef.current) {
      return;
    }

    const now = performance.now() / 1000 - startTimeRef.current;
    const untilHit = note.hitAt - now;
    const visible = untilHit <= travelTime + 0.12 && untilHit >= -0.62;
    groupRef.current.visible = visible;

    if (!visible) {
      return;
    }

    const distance = clamp(untilHit / travelTime, 0, 1) * spawnDistance;
    const hitFade = note.judgedAt ? clamp((now - note.judgedAt) / 0.36, 0, 1) : 0;
    const missFade = note.judged === "miss" ? hitFade : 0;
    const hitScale = note.judged === "perfect" ? 1 + (1 - hitFade) * 0.48 : 1 + (1 - hitFade) * 0.18;
    const alpha = note.judged ? 1 - hitFade : 1;

    groupRef.current.position.set(vector.x * distance, vector.y * distance, 0.8);
    groupRef.current.scale.setScalar(note.judged === "miss" ? 1 - missFade * 0.28 : hitScale);

    if (bodyRef.current) {
      bodyRef.current.opacity = alpha * (note.judged === "miss" ? 0.26 : 0.92);
    }

    if (glowRef.current) {
      glowRef.current.opacity = alpha * (note.judged === "miss" ? 0.12 : 0.55);
    }
  });

  return (
    <group ref={groupRef}>
      <RoundedPlane width={1.28} height={1.28} radius={0.18} color={lane.color} materialRef={glowRef} opacity={0.54} z={-0.1} />
      <RoundedPlane width={1.0} height={1.0} radius={0.16} color={lane.color} materialRef={bodyRef} opacity={0.88} z={0} />
      <RoundedPlane width={0.83} height={0.83} radius={0.12} color="#0b0713" opacity={0.62} z={0.05} />
      <ArrowMark color="#ffffff" rotation={lane.angle} />
      <mesh position={[0, -0.68, -0.15]}>
        <planeGeometry args={[0.72, 0.11]} />
        <meshBasicMaterial color={lane.color} transparent opacity={0.42} toneMapped={false} />
      </mesh>
    </group>
  );
}

function RoundedPlane({
  width,
  height,
  radius,
  color,
  opacity,
  z,
  materialRef,
}: {
  width: number;
  height: number;
  radius: number;
  color: string;
  opacity: number;
  z: number;
  materialRef?: RefObject<ThreeMeshBasicMaterial | null>;
}) {
  const geometry = useMemo(() => {
    const x = -width / 2;
    const y = -height / 2;
    const shape = new Shape();

    shape.moveTo(x + radius, y);
    shape.lineTo(x + width - radius, y);
    shape.quadraticCurveTo(x + width, y, x + width, y + radius);
    shape.lineTo(x + width, y + height - radius);
    shape.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    shape.lineTo(x + radius, y + height);
    shape.quadraticCurveTo(x, y + height, x, y + height - radius);
    shape.lineTo(x, y + radius);
    shape.quadraticCurveTo(x, y, x + radius, y);

    return new ShapeGeometry(shape, 8);
  }, [height, radius, width]);

  return (
    <mesh geometry={geometry} position={[0, 0, z]}>
      <meshBasicMaterial ref={materialRef} color={color} transparent opacity={opacity} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

function ArrowMark({ color, rotation }: { color: string; rotation: number }) {
  return (
    <group rotation={[0, 0, rotation]} position={[0, 0.02, 0.16]}>
      <mesh position={[0, -0.08, 0]}>
        <planeGeometry args={[0.18, 0.52]} />
        <meshBasicMaterial color={color} transparent opacity={0.98} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.22, 0]}>
        <shapeGeometry args={[arrowHeadShape]} />
        <meshBasicMaterial color={color} transparent opacity={0.98} toneMapped={false} />
      </mesh>
    </group>
  );
}

const arrowHeadShape = (() => {
  const shape = new Shape();
  shape.moveTo(0, 0.32);
  shape.lineTo(-0.34, -0.08);
  shape.lineTo(-0.13, -0.08);
  shape.lineTo(-0.13, -0.28);
  shape.lineTo(0.13, -0.28);
  shape.lineTo(0.13, -0.08);
  shape.lineTo(0.34, -0.08);
  shape.closePath();
  return shape;
})();

function CenterRing() {
  return (
    <group position={[0, 0, 0.25]}>
      <mesh>
        <ringGeometry args={[1.08, 1.18, 128]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.78} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0, -0.04]}>
        <ringGeometry args={[1.2, 1.44, 128]} />
        <meshBasicMaterial color="#bc5bff" transparent opacity={0.22} depthWrite={false} toneMapped={false} />
      </mesh>
      {Array.from({ length: 28 }, (_, index) => {
        const angle = (index / 28) * Math.PI * 2;
        return (
          <mesh key={index} position={[Math.cos(angle) * 1.16, Math.sin(angle) * 1.16, 0.08]} rotation={[0, 0, angle]}>
            <planeGeometry args={[0.08, 0.26]} />
            <meshBasicMaterial color={index % 4 === 0 ? "#ffcf32" : "#ffffff"} transparent opacity={0.9} toneMapped={false} />
          </mesh>
        );
      })}
    </group>
  );
}

function CenterReticle() {
  return (
    <group position={[0, 0, 1]}>
      <mesh>
        <planeGeometry args={[0.04, 0.58]} />
        <meshBasicMaterial color="#dce8ff" transparent opacity={0.76} toneMapped={false} />
      </mesh>
      <mesh>
        <planeGeometry args={[0.58, 0.04]} />
        <meshBasicMaterial color="#dce8ff" transparent opacity={0.76} toneMapped={false} />
      </mesh>
    </group>
  );
}

function RadialGrid() {
  return (
    <group position={[0, 0, -2]}>
      {Array.from({ length: 7 }, (_, index) => (
        <mesh key={`ring-${index}`}>
          <ringGeometry args={[2 + index * 1.06, 2.015 + index * 1.06, 128]} />
          <meshBasicMaterial color={index % 2 ? "#395cff" : "#a12cff"} transparent opacity={0.13 - index * 0.01} toneMapped={false} />
        </mesh>
      ))}
      {Array.from({ length: 32 }, (_, index) => {
        const angle = (index / 32) * Math.PI * 2;
        return (
          <mesh key={`ray-${index}`} rotation={[0, 0, angle]}>
            <planeGeometry args={[12.8, index % 4 === 0 ? 0.018 : 0.01]} />
            <meshBasicMaterial color={index % 4 === 0 ? "#7a33ff" : "#1bbcff"} transparent opacity={index % 4 === 0 ? 0.16 : 0.07} toneMapped={false} />
          </mesh>
        );
      })}
    </group>
  );
}

function Starfield() {
  const geometry = useMemo(() => {
    const positions = new Float32Array(210 * 3);

    for (let index = 0; index < 210; index += 1) {
      const xSeed = seededNoise(index * 3 + 11);
      const ySeed = seededNoise(index * 3 + 23);
      const zSeed = seededNoise(index * 3 + 37);
      positions[index * 3] = (xSeed - 0.5) * 21;
      positions[index * 3 + 1] = (ySeed - 0.5) * 12;
      positions[index * 3 + 2] = -2.4 - zSeed * 1.5;
    }

    const points = new BufferGeometry();
    points.setAttribute("position", new BufferAttribute(positions, 3));
    return points;
  }, []);

  return (
    <points geometry={geometry}>
      <pointsMaterial color="#b654ff" size={0.035} transparent opacity={0.72} depthWrite={false} toneMapped={false} />
    </points>
  );
}

function seededNoise(seed: number) {
  const value = Math.sin(seed * 78.233) * 43758.5453;
  return value - Math.floor(value);
}
