// Activating the agent of Infrarium: an AI, a key, a model. All the rest has an answer already, and is folded.
import { TriangleAlert } from "lucide-react";
import { useRef, useState } from "react";
import { FORMATS, type Format } from "./ais";
import { call, type Schemas } from "./client";
import { PlaceField, Problem, useAll, type Agent } from "./common";
import { Banner, Button, Choices, Field, Input, More, Select, toasts } from "./ds";
import { language, T } from "./text";
import { explain } from "./words";

/** One word, to choose among them. */
const shortName = (f: Schemas["AIFamily"]) => (f.id === "other" ? T.otherShort : f.name.split(" ")[0]!);
export const familyName = (f: Schemas["AIFamily"]) => (f.id === "other" ? T.otherAI : language() === "fr" ? f.name.replace(" and ", " et ") : f.name);

/** Every AI is offered the same way, and none is chosen for the person. The names of the models come from the provider. */
export function Activate({ onMade }: { onMade(a: Agent): void }) {
  const { agents, ai, reload } = useAll(), [id, setId] = useState(ai.family);
  const family = ai.families.find((f) => f.id === id), other = id === "other";
  // Another AI is one address: a second agent uses the same.
  const same = other && ai.family === "other" ? agents.find((a) => a.ai)?.ai : undefined;
  const [typed, setTyped] = useState(""), [formatOf, setFormat] = useState<Format>("chat"), [key, setKey] = useState(""), [variable, setVariable] = useState("");
  const [models, setModels] = useState<string[]>(), [model, setModel] = useState(""), [name, setName] = useState(""), [place, setPlace] = useState("");
  const [busy, setBusy] = useState<"models" | "make">(), [problem, setProblem] = useState<string>();
  const address = (family?.address ?? same?.address ?? typed).trim().replace(/\/+$/, ""), format = family?.format ?? same?.format ?? formatOf;
  const others = id === undefined || id === ai.family ? [] : agents.filter((a) => a.family !== id && (a.family ?? ai.family));
  const asked = useRef("");

  /** The list comes by itself once the key is there. The system asks the person first, the first time an address is used. */
  const list = async (key: string, address: string, variable: string, again = false) => {
    const what = [format, address, key, variable].join("\n");
    if (!address || (!key && !variable && !other) || (asked.current === what && !again)) return;
    asked.current = what;
    setBusy("models");
    setProblem(undefined);
    setModels(undefined);
    const r = await window.infrarium.aiModels(format, address, key, variable, language()).catch((e: Error) => ({ models: undefined, refusal: { code: "app", message: e.message } }));
    if (asked.current !== what) return; // something was changed meanwhile
    setBusy(undefined);
    setModels(r.models);
    if (r.models?.length && !r.models.includes(model)) setModel("");
    if (r.refusal?.code !== "cancelled") setProblem(r.refusal && explain(r.refusal));
  };
  const restart = () => { asked.current = ""; setBusy(undefined); setModels(undefined); setModel(""); setProblem(undefined); };
  const make = async () => {
    setBusy("make");
    setProblem(undefined);
    try {
      for (const a of others) await call("DELETE", `/agents/${a.id}`);
      if (id !== ai.family) await call("PUT", "/ai", { family: id! } satisfies Schemas["NewAIChoice"]);
      const from = variable.trim() ? `env:${variable.trim()}` : key.trim() ? "system" : "none";
      const agent = await call<Agent>("POST", "/agents", { name: name.trim() || (other ? model.trim() : shortName(family!)), places: place ? [place] : [], ai: { format, address, model: model.trim(), key: from } } satisfies Schemas["NewAgent"]);
      const refusal = from === "system" ? await window.infrarium.aiKey(agent.id, key.trim()) : undefined;
      if (refusal) {
        await call("DELETE", `/agents/${agent.id}`).catch(() => undefined); // without its key it is of no use, and why it has none matters more
        setProblem(explain(refusal));
      } else {
        setKey("");
        await reload();
        onMade(agent);
        return;
      }
    } catch (e) {
      setProblem((e as Error).message);
    }
    await reload();
    setBusy(undefined);
  };
  const hasKey = !!key.trim() || !!variable.trim() || other;
  return (
    <form className="stack loose" onSubmit={(e) => { e.preventDefault(); void make(); }}>
      <Choices row label={T.whichAI} value={id} onChange={(x) => { setId(x); setKey(""); restart(); }} options={ai.families.map((f) => ({ value: f.id, label: shortName(f) }))} />
      {others.length > 0 && <Banner tone="warn" icon={TriangleAlert}>{T.losesAccess(others.map((a) => a.name).join(", "))}</Banner>}
      {family && <>
        {other && !same && <Field label={T.aiAddress}>{(p) => <Input {...p} value={typed} placeholder="http://localhost:11434/v1" onChange={(e) => { setTyped(e.target.value); setKey(""); restart(); }} onBlur={() => void list(key.trim(), address, variable.trim())} />}</Field>}
        {!variable.trim() && <Field label={T.keyOf[family.id] ?? T.key} hint={T.keyHint[family.id]}>{(p) => <Input {...p} type="password" value={key} onBlur={() => void list(key.trim(), address, "")}
          onChange={(e) => { const now = e.target.value, pasted = now.length - key.length > 7; setKey(now); restart(); if (pasted) void list(now.trim(), address, ""); }} />}</Field>}
        <Field label={T.model}>{(p) => (models && !models.length
          ? <Input {...p} value={model} onChange={(e) => setModel(e.target.value)} />
          : <Select id={p.id} label={T.model} value={model} disabled={!models} onChange={setModel} options={[{ value: "", label: busy === "models" ? T.readingModels : models ? T.choosePlease : T.afterKey }, ...(models ?? []).map((m) => ({ value: m, label: m }))]} />)}</Field>
        {problem && <Problem>{problem}</Problem>}
        {!models && !busy && hasKey && address && asked.current && <div><Button size="sm" onClick={() => void list(key.trim(), address, variable.trim(), true)}>{T.listModels}</Button></div>}
        <Button type="submit" variant="primary" size="lg" full busy={busy === "make"} disabled={!hasKey || !address || !model.trim() || busy === "models"}>{T.connect}</Button>
        <More title={T.advanced}><div className="stack loose" style={{ padding: "8px 0" }}>
          <p className="muted small">{T.aiNote[family.id]}</p>
          {other && !same && <Field label={T.aiFormat}>{(p) => <Select id={p.id} label={T.aiFormat} value={formatOf} onChange={(v) => { setFormat(v); restart(); }} options={FORMATS.map((f) => ({ value: f.id, label: f.name }))} />}</Field>}
          <Field label={T.variable} hint={T.keyVariableText}>{(p) => <Input {...p} value={variable} placeholder="MY_AI_KEY" onChange={(e) => { setVariable(e.target.value); setKey(""); restart(); }} onBlur={() => void list("", address, variable.trim())} />}</Field>
          <Field label={T.itsName}>{(p) => <Input {...p} value={name} maxLength={120} placeholder={other ? model : shortName(family)} onChange={(e) => setName(e.target.value)} />}</Field>
          <PlaceField label={T.maySee} empty={T.everything} value={place} onChange={setPlace} />
        </div></More>
      </>}
      {!family && problem && <Problem>{problem}</Problem>}
    </form>
  );
}

/** The model in use, by the exact name its provider gives. The others are read when the list opens. */
export function ModelPick({ agent, id, quiet }: { agent: Agent; id?: string; quiet?: boolean }) {
  const { reload, onReset, talks } = useAll(), [models, setModels] = useState<string[]>(), [reading, setReading] = useState(false), [problem, setProblem] = useState<string>(), now = agent.ai!.model;
  const read = async () => {
    if (models || reading) return;
    setReading(true);
    const r = await window.infrarium.aiModelsOf(agent.id, language()).catch((e: Error) => ({ models: undefined, refusal: { code: "app", message: e.message } }));
    setReading(false);
    setModels(r.models);
    setProblem(r.refusal && r.refusal.code !== "cancelled" ? explain(r.refusal) : undefined);
  };
  const change = async (model: string) => {
    if (model === now) return;
    try {
      await call("PATCH", `/agents/${agent.id}`, { model } satisfies Schemas["AgentChange"]);
      // What one model wrote may mean nothing to another.
      if (talks[agent.id]?.lines.length) { onReset(agent.id); toasts.add({ title: T.newModel(model) }); }
      await reload();
    } catch (e) {
      setProblem((e as Error).message);
    }
  };
  return <>
    <Select id={id} quiet={quiet} label={T.model} value={now} onOpen={() => void read()} disabled={talks[agent.id]?.busy} note={reading ? T.readingModels : undefined} onChange={(m) => void change(m)} options={[...new Set([now, ...(models ?? [])])].map((m) => ({ value: m, label: m }))} />
    {problem && <Problem>{problem}</Problem>}
  </>;
}
