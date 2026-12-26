import { useState } from "react";
import data from "./example.json";
import type { World } from "./nest";
import { WorldPage, type Seen } from "./WorldPage";

/** The made-up company, read from the fixtures by the same engine. It never reaches the real one. */
export default function Example({ onLeave }: { onLeave(): void }) {
  const [seen, setSeen] = useState<Seen>({ level: "", view: "3d", access: false, filter: {} });
  return (
    <div className="app"><div className="page">
      <WorldPage world={data as unknown as World} seen={seen} see={(c) => setSeen((s) => ({ ...s, ...c }))} reload={() => Promise.resolve()} onAdd={onLeave} example={{ onLeave }} />
    </div></div>
  );
}
