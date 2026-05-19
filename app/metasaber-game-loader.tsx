"use client";

import dynamic from "next/dynamic";

const MetaSaberGame = dynamic(() => import("./metasaber-game"), {
  ssr: false,
  loading: () => (
    <main className="game-shell">
      <p className="hud hud-top-left">Loading…</p>
    </main>
  ),
});

export default function MetaSaberGameLoader() {
  return <MetaSaberGame />;
}
