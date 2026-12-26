import { useState } from "react";
import { AIS, FORMATS, type Format } from "./ais";
import { call, type Schemas } from "./client";
import type { Tree } from "./nest";
import { PlacePicker } from "./Place";
import { language, T } from "./text";
import { explain } from "./words";

type Agent = Schemas["Agent"];
type KeyIn = "system" | "env" | "none";

/** Makes an agent from an AI the person chooses and a key of theirs. Nothing is chosen for them. */
export function OwnAI({ tree, onMade }: { tree: Tree; onMade(id: string): Promise<void> }) {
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
    <form className="form" onSubmit={(e) => { e.preventDefault(); void make(); }}>
      <fieldset>
        <legend>{T.whichAI}</legend>
        <div className="choices">
          {[...AIS, { id: "other", name: T.otherAI }].map((a) => <label key={a.id} className="check"><input type="radio" name="ai" checked={id === a.id} onChange={() => choose(a.id)} />{a.name}</label>)}
        </div>
      </fieldset>
      {id && <p className="small">{T.aiNote[id]}</p>}
      {id === "other" && (
        <div className="fields">
          <label>{T.aiAddress}<input value={address} placeholder="http://localhost:11434/v1" onChange={(e) => { setAddress(e.target.value); setKey(""); setModels(undefined); }} /></label>
          <label>{T.aiFormat}
            <select value={format} onChange={(e) => setFormat(e.target.value as Format)}>
              <option value="">{T.choosePlease}</option>
              {FORMATS.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
        </div>
      )}
      {id && format && where && (
        <>
          <div className="fields">
            <label>{T.keyIs}
              <select value={keyIn} onChange={(e) => { setKeyIn(e.target.value as KeyIn); setModels(undefined); }}>
                <option value="system">{T.keySystem}</option>
                <option value="env">{T.keyVariable}</option>
                {id === "other" && <option value="none">{T.keyNone}</option>}
              </select>
            </label>
            {keyIn === "system" && <label>{T.key}<input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /></label>}
            {keyIn === "env" && <label>{T.variable}<input value={variable} placeholder="MY_AI_KEY" onChange={(e) => setVariable(e.target.value)} /></label>}
          </div>
          <p className="small">{keyIn === "env" ? T.keyVariableText : keyIn === "none" ? "" : T.keyText}</p>
          <div className="row">
            <label>{T.model}
              {models?.length
                ? <select value={model} onChange={(e) => setModel(e.target.value)}><option value="">{T.choosePlease}</option>{models.map((m) => <option key={m}>{m}</option>)}</select>
                : <input value={model} onChange={(e) => setModel(e.target.value)} />}
            </label>
            {keyIn !== "env" && !models?.length && <button type="button" disabled={busy || !hasKey} onClick={list}>{T.listModels}</button>}
          </div>
          <div className="fields">
            <label>{T.monthly}<input type="number" min={1000} step={1000} value={tokens} onChange={(e) => setTokens(e.target.value)} /></label>
            <label>{T.itsName}<input value={name} maxLength={120} placeholder={known?.name ?? model} onChange={(e) => setName(e.target.value)} /></label>
          </div>
          <p className="small">{T.monthlyText}</p>
          <PlacePicker tree={tree} label={T.maySee} empty={T.everything} value={place} onChange={setPlace} />
          <div className="row"><button className="main" disabled={busy || !hasKey || !model.trim() || !(Number(tokens) >= 1000)}>{busy ? T.wait : T.addAI}</button></div>
        </>
      )}
      {problem && <p role="alert" className="alert">{problem}</p>}
    </form>
  );
}
