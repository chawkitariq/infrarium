import { Info } from "lucide-react";
import { useState } from "react";
import { AIS, FORMATS, type Format } from "./ais";
import { call, type Schemas } from "./client";
import { PlaceField, Problem } from "./common";
import { Banner, Button, Choices, Field, Input, Select } from "./ds";
import { language, T } from "./text";
import { explain } from "./words";

type Agent = Schemas["Agent"];
type KeyIn = "system" | "env" | "none";

/** Makes an agent from an AI the person chooses and a key of theirs. Nothing is chosen for them. */
export function OwnAI({ onMade }: { onMade(id: string): Promise<void> }) {
  const [id, setId] = useState<string>();
  const [format, setFormat] = useState<Format | "">("");
  const [address, setAddress] = useState("");
  const [keyIn, setKeyIn] = useState<KeyIn>("system");
  const [key, setKey] = useState("");
  const [variable, setVariable] = useState("");
  const [models, setModels] = useState<string[]>();
  const [model, setModel] = useState("");
  const [tokens, setTokens] = useState("1000000");
  const [place, setPlace] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const known = AIS.find((a) => a.id === id);
  const choose = (x: string) => {
    const ai = AIS.find((a) => a.id === x);
    setId(x);
    setFormat(ai?.format ?? "");
    setAddress(ai?.address ?? "");
    setModels(undefined);
    setModel("");
    setKey(""); // a key is only for the AI it was typed for
    setKeyIn("system");
    setProblem(undefined);
  };
  const run = async (f: () => Promise<string | undefined>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      setProblem(await f());
    } catch (e) {
      setProblem((e as Error).message);
    }
    setBusy(false);
  };
  const where = address.trim().replace(/\/+$/, "");
  const list = () => run(async () => {
    const r = await window.infrarium.aiModels(format, where, keyIn === "none" ? "" : key.trim(), language());
    setModels(r.models);
    return r.refusal && explain(r.refusal);
  });
  const make = () => run(async () => {
    const agent = await call<Agent>("POST", "/agents", {
      name: name.trim() || (known ? known.name : model), places: place ? [place] : [],
      ai: { format: format as Format, address: where, model: model.trim(), key: keyIn === "env" ? `env:${variable.trim()}` : keyIn, monthlyTokens: Number(tokens) },
    } satisfies Schemas["NewAgent"]);
    const refusal = keyIn === "system" ? await window.infrarium.aiKey(agent.id, key.trim()) : undefined;
    if (refusal) {
      await call("DELETE", `/agents/${agent.id}`).catch(() => undefined); // without its key it is of no use, and why it has none matters more
      return explain(refusal);
    }
    setKey("");
    await onMade(agent.id);
    return undefined;
  });
  const hasKey = keyIn === "none" || (keyIn === "env" ? variable.trim() : key.trim());
  return (
    <form className="stack loose" onSubmit={(e) => { e.preventDefault(); void make(); }}>
      <Choices label={T.whichAI} value={id} onChange={choose} options={[...AIS, { id: "other", name: T.otherAI }].map((a) => ({ value: a.id, label: a.name }))} />
      {id && <Banner icon={Info}>{T.aiNote[id]}</Banner>}
      {id === "other" && <>
        <Field label={T.aiAddress}>{(p) => <Input {...p} value={address} placeholder="http://localhost:11434/v1" onChange={(e) => { setAddress(e.target.value); setKey(""); setModels(undefined); }} />}</Field>
        <Field label={T.aiFormat}>{(p) => <Select id={p.id} label={T.aiFormat} value={format} onChange={(v) => setFormat(v as Format | "")} options={[{ value: "", label: T.choosePlease }, ...FORMATS.map((f) => ({ value: f.id, label: f.name }))]} />}</Field></>}
      {id && format && where && <>
        <Field label={T.keyIs} hint={keyIn === "env" ? T.keyVariableText : keyIn === "none" ? undefined : T.keyText}>{(p) => <Select id={p.id} label={T.keyIs} value={keyIn} onChange={(v) => { setKeyIn(v); setModels(undefined); }}
          options={[{ value: "system" as KeyIn, label: T.keySystem }, { value: "env" as KeyIn, label: T.keyVariable }, ...(id === "other" ? [{ value: "none" as KeyIn, label: T.keyNone }] : [])]} />}</Field>
        {keyIn === "system" && <Field label={T.key}>{(p) => <Input {...p} type="password" value={key} onChange={(e) => setKey(e.target.value)} />}</Field>}
        {keyIn === "env" && <Field label={T.variable}>{(p) => <Input {...p} value={variable} placeholder="MY_AI_KEY" onChange={(e) => setVariable(e.target.value)} />}</Field>}
        <div className="row" style={{ alignItems: "flex-end" }}><div className="grow"><Field label={T.model}>{(p) => (models?.length
          ? <Select id={p.id} label={T.model} value={model} onChange={setModel} options={[{ value: "", label: T.choosePlease }, ...models.map((m) => ({ value: m, label: m }))]} />
          : <Input {...p} value={model} onChange={(e) => setModel(e.target.value)} />)}</Field></div>
          {keyIn !== "env" && !models?.length && <Button disabled={busy || !hasKey} onClick={list}>{T.listModels}</Button>}</div>
        <Field label={T.monthly} hint={T.monthlyText}>{(p) => <Input {...p} type="number" min={1000} step={1000} value={tokens} onChange={(e) => setTokens(e.target.value)} />}</Field>
        <Field label={T.itsName}>{(p) => <Input {...p} value={name} maxLength={120} placeholder={known?.name ?? model} onChange={(e) => setName(e.target.value)} />}</Field>
        <PlaceField label={T.maySee} empty={T.everything} value={place} onChange={setPlace} />
        <Button type="submit" variant="primary" size="lg" full busy={busy} disabled={!hasKey || !model.trim() || !(Number(tokens) >= 1000)}>{T.addAI}</Button>
      </>}
      {problem && <Problem>{problem}</Problem>}
    </form>
  );
}
