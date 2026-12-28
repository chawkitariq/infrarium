// The Infrarium components. Behaviour and keyboard come from Base UI, looks from ds.css and tokens.css.
// A screen uses these and never styles a button, a field or a menu itself.
import { Checkbox as BCheckbox } from "@base-ui/react/checkbox";
import { Dialog as BDialog } from "@base-ui/react/dialog";
import { Menu as BMenu } from "@base-ui/react/menu";
import { Select as BSelect } from "@base-ui/react/select";
import { Switch as BSwitch } from "@base-ui/react/switch";
import { Tabs as BTabs } from "@base-ui/react/tabs";
import { Toast as BToast } from "@base-ui/react/toast";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { Toggle } from "@base-ui/react/toggle";
import { Tooltip as BTooltip } from "@base-ui/react/tooltip";
import { Check, ChevronDown, ChevronRight, LoaderCircle, Search as SearchIcon, X, type LucideIcon } from "lucide-react";
import { CSPProvider } from "@base-ui/react/csp-provider";
import { W } from "./words";
import { Fragment, useEffect, useId, useMemo, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactElement, type ReactNode, type Ref } from "react";

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

/* ---- Actions ---- */

export type Variant = "primary" | "secondary" | "ghost" | "agent" | "danger";
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> { variant?: Variant; size?: "sm" | "lg"; icon?: LucideIcon; busy?: boolean; full?: boolean; ref?: Ref<HTMLButtonElement> }

/** One `primary` per view at most. `agent` starts the work of an AI. `danger` deletes something real. */
export function Button({ variant = "secondary", size, icon: Icon, busy, full, className, children, disabled, ...rest }: ButtonProps) {
  const I = busy ? LoaderCircle : Icon;
  return (
    <button type="button" {...rest} disabled={disabled || busy} aria-busy={busy || undefined} className={cx("btn", variant, size, full && "full", busy && "busy", !children && "icon", className)}>
      {I && <I aria-hidden />}{children}
    </button>
  );
}

export const Kbd = ({ children }: { children: ReactNode }) => <kbd className="kbd">{children}</kbd>;

export function Tooltip({ text, keys, side = "top", children }: { text: string; keys?: string; side?: "top" | "bottom" | "left" | "right"; children: ReactElement<Record<string, unknown>> }) {
  return (
    <BTooltip.Root>
      <BTooltip.Trigger render={children} />
      <BTooltip.Portal><BTooltip.Positioner className="positioner" side={side} sideOffset={7}>
        <BTooltip.Popup className="tip">{text}{keys && <Kbd>{keys}</Kbd>}</BTooltip.Popup>
      </BTooltip.Positioner></BTooltip.Portal>
    </BTooltip.Root>
  );
}

/** An icon alone always has a name, shown on hover with its key. */
export function IconButton({ label, keys, side, variant = "ghost", ...rest }: Omit<ButtonProps, "children"> & { label: string; keys?: string; side?: "top" | "bottom" | "left" | "right"; icon: LucideIcon }) {
  return <Tooltip text={label} keys={keys} side={side}><Button variant={variant} aria-label={label} {...rest} /></Tooltip>;
}

export interface MenuItem { label: string; icon?: LucideIcon; keys?: string; danger?: boolean; on?: boolean; onSelect(): void }
export function Menu({ trigger, items, label }: { trigger: ReactElement<Record<string, unknown>>; items: (MenuItem | "line" | { group: string })[]; label?: string }) {
  return (
    <BMenu.Root>
      <BMenu.Trigger render={trigger} />
      <BMenu.Portal><BMenu.Positioner className="positioner" sideOffset={6} align="start">
        <BMenu.Popup className="popup" aria-label={label}>
          {items.map((x, i) => x === "line" ? <hr key={i} /> : "group" in x ? <div key={i} className="group">{x.group}</div> : (
            <BMenu.Item key={i} className={cx("item", x.danger && "danger")} onClick={x.onSelect}>
              {x.icon && <x.icon aria-hidden />}{x.label}{x.on && <><Check className="tick" aria-hidden /><span className="sr">{W.chosen}</span></>}{x.keys && <Kbd>{x.keys}</Kbd>}
            </BMenu.Item>
          ))}
        </BMenu.Popup>
      </BMenu.Positioner></BMenu.Portal>
    </BMenu.Root>
  );
}

/* ---- Fields ---- */

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children(p: { id: string; "aria-describedby"?: string; "aria-invalid"?: true }): ReactNode }) {
  const id = useId(), about = hint || error ? `${id}-about` : undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({ id, "aria-describedby": about, "aria-invalid": error ? true : undefined })}
      {error ? <p id={about} className="error" role="alert">{error}</p> : hint && <p id={about} className="hint">{hint}</p>}
    </div>
  );
}
export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) => <input className={cx("input", className)} autoComplete="off" {...p} />;
export const Search = ({ label, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string; ref?: Ref<HTMLInputElement> }) => <div className="search"><SearchIcon aria-hidden /><Input aria-label={label} placeholder={label} {...p} /></div>;

export interface Option<T extends string> { value: T; label: string; icon?: LucideIcon; depth?: number }
export function Select<T extends string>({ id, label, value, options, onChange, quiet, disabled, note, onOpen }: { id?: string; label: string; value: T; options: Option<T>[]; onChange(v: T): void; quiet?: boolean; disabled?: boolean; /** Shown under the options, such as while more of them are read. */ note?: string; onOpen?(): void }) {
  return (
    <BSelect.Root value={value} onValueChange={(v) => v !== null && onChange(v as T)} items={options} disabled={disabled} onOpenChange={(o) => o && onOpen?.()}>
      <BSelect.Trigger id={id} className={cx("select", quiet && "quiet")} aria-label={label}><BSelect.Value className="ellipsis" /><ChevronDown aria-hidden /></BSelect.Trigger>
      <BSelect.Portal><BSelect.Positioner className="positioner" sideOffset={6} alignItemWithTrigger={false}>
        <BSelect.Popup className="popup">
          {options.map((o) => (
            <BSelect.Item key={o.value} value={o.value} className="item" style={{ paddingLeft: 9 + (o.depth ?? 0) * 16 }}>
              {o.icon && <o.icon aria-hidden />}<BSelect.ItemText>{o.label}</BSelect.ItemText><BSelect.ItemIndicator className="tick"><Check aria-hidden /></BSelect.ItemIndicator>
            </BSelect.Item>
          ))}
          {note && <p className="group" role="status">{note}</p>}
        </BSelect.Popup>
      </BSelect.Positioner></BSelect.Portal>
    </BSelect.Root>
  );
}

export function Switch({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange(v: boolean): void }) {
  const id = useId();
  return (
    <div className="row" style={{ alignItems: "flex-start", gap: 12 }}>
      <span className="grow"><span id={id} className="h-section">{label}</span>{hint && <span className="muted small" style={{ display: "block" }}>{hint}</span>}</span>
      <BSwitch.Root className="switch" aria-labelledby={id} checked={checked} onCheckedChange={onChange}><BSwitch.Thumb /></BSwitch.Root>
    </div>
  );
}
export function Checkbox({ label, hint, end, checked, disabled, onChange }: { label: string; hint?: ReactNode; end?: ReactNode; checked: boolean; disabled?: boolean; onChange(v: boolean): void }) {
  const id = useId();
  return (
    <div className="row" style={{ alignItems: hint ? "flex-start" : undefined }}>
      <BCheckbox.Root className="check" aria-labelledby={id} checked={checked} disabled={disabled} onCheckedChange={onChange}><BCheckbox.Indicator><Check aria-hidden /></BCheckbox.Indicator></BCheckbox.Root>
      <span className="grow"><span id={id}>{label}</span>{hint && <span className="muted small" style={{ display: "block" }}>{hint}</span>}</span>{end}
    </div>
  );
}
/** Two to four exclusive views of the same thing. */
export function Segmented<T extends string>({ label, value, options, onChange, full }: { label: string; value: T; options: Option<T>[]; onChange(v: T): void; full?: boolean }) {
  return (
    <ToggleGroup aria-label={label} className={cx("segmented", full && "full")} value={[value]} onValueChange={(v) => v[0] && onChange(v[0] as T)}>
      {options.map((o) => <Toggle key={o.value} value={o.value}>{o.icon && <o.icon aria-hidden />}{o.label}</Toggle>)}
    </ToggleGroup>
  );
}
export function Choices<T extends string>({ label, value, options, onChange, row }: { /** Side by side under their label, for a few short names. */ row?: boolean; label: string; value?: T; options: (Option<T> & { hint?: string; end?: ReactNode })[]; onChange(v: T): void }) {
  const at = Math.max(0, options.findIndex((o) => o.value === value));
  const box = useRef<HTMLDivElement>(null);
  const list = (
    <div ref={box} role="radiogroup" aria-label={label} className={row ? "row wrap choices" : "stack"} style={{ gap: 8 }} onKeyDown={(e) => {
      const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!by) return;
      e.preventDefault();
      const next = (at + by + options.length) % options.length;
      onChange(options[next]!.value);
      (box.current?.children[next] as HTMLElement).focus();
    }}>
      {options.map((o, i) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} tabIndex={i === at ? 0 : -1} className="choice" onClick={() => onChange(o.value)}>
          <span className="grow"><b>{o.label}</b>{o.hint && <small>{o.hint}</small>}</span>{o.end}
        </button>
      ))}
    </div>
  );
  return row ? <div className="field"><span className="label" aria-hidden>{label}</span>{list}</div> : list;
}

/* ---- Facts ---- */

export type Tone = "agent" | "warn" | "danger" | "ok";
export const Badge = ({ tone, icon: Icon, children }: { tone?: Tone; icon?: LucideIcon; children: ReactNode }) => <span className={cx("badge", tone)}>{Icon && <Icon aria-hidden />}{children}</span>;
/** Agents are squares, people are circles. Every agent looks the same: no AI has a special place. */
export const Avatar = ({ name, person, busy, large }: { name: string; person?: boolean; busy?: boolean; large?: boolean }) => (
  <span className={cx("avatar", person && "person", large && "lg")} aria-hidden>{name.split(/[\s’'()]+/).filter((w) => w && !/^d$/i.test(w)).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}{busy !== undefined && <i className={busy ? "busy" : ""} />}</span>
);
export const Facts = ({ rows }: { rows: [string, ReactNode][] }) => <dl className="kv">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
export const Figures = ({ rows }: { rows: [string, ReactNode][] }) => <div className="figures">{rows.map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div>;
export const Progress = ({ value, label }: { value: number; label: string }) => <div className="progress" role="progressbar" aria-label={label} aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${value * 100}%` }} /></div>;
export const Banner = ({ tone, icon: Icon, children, action }: { tone?: Tone; icon?: LucideIcon; children: ReactNode; action?: ReactNode }) => <div className={cx("banner", tone)}>{Icon && <Icon aria-hidden />}<p className="grow">{children}</p>{action}</div>;
export const Empty = ({ icon: Icon, title, text, action }: { icon: LucideIcon; title: string; text: string; action?: ReactNode }) => <div className="empty"><Icon aria-hidden /><h3 className="h-section">{title}</h3><p>{text}</p>{action}</div>;
export const Line = ({ title, text, start, end, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title"> & { title: ReactNode; text?: ReactNode; start?: ReactNode; end?: ReactNode }) => (
  <button type="button" className="line" {...rest}>{start}<span className="grow"><b>{title}</b>{text && <small>{text}</small>}</span>{end}</button>
);
export const More = ({ title, children }: { title: string; children: ReactNode }) => <details><summary><ChevronRight aria-hidden />{title}</summary>{children}</details>;

export interface Step { id: string; title: string; text?: string; state: "todo" | "now" | "done" | "failed"; onSelect?(): void }
export const Steps = ({ steps }: { steps: Step[] }) => (
  <ol className="steps">{steps.map((s, i) => (
    <li key={s.id} className={s.state} aria-current={s.state === "now" || s.state === "failed" ? "step" : undefined}>
      <button type="button" onClick={s.onSelect}><span className="dot">{s.state === "done" ? <Check aria-label={W.done} /> : s.state === "failed" ? <X aria-label={W.stopped} /> : i + 1}</span><span className="grow" style={{ textAlign: "left" }}><b>{s.title}</b>{s.text && <small>{s.text}</small>}</span></button>
    </li>
  ))}</ol>
);

/* ---- Containers ---- */

/** A side panel holds one subject. Its main action stays at the bottom, always in view. */
export function Panel({ title, sub, start, children, footer, onClose, onBack }: { title: string; sub?: ReactNode; start?: ReactNode; children: ReactNode; footer?: ReactNode; onClose?(): void; onBack?: ReactNode }) {
  return (
    <section className="panel" aria-label={title}>
      <header>{start}<div className="grow">{onBack}<h2 className="h-panel">{title}</h2>{sub && <div className="muted">{sub}</div>}</div>{onClose && <IconButton size="sm" icon={X} label={W.close} keys={W.escape} side="left" onClick={onClose} />}</header>
      <div className="body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </section>
  );
}
export function Dialog({ open, onClose, title, text, children, className }: { open: boolean; onClose(): void; title: string; text?: string; children: ReactNode; className?: string }) {
  return (
    <BDialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <BDialog.Portal><BDialog.Backdrop className="backdrop" /><BDialog.Popup className={cx("dialog", className)}>
        <BDialog.Title className={className === "palette" ? "sr" : "h-panel"} style={text || className ? undefined : { marginBottom: 18 }}>{title}</BDialog.Title>
        {text && <BDialog.Description className="muted" style={{ margin: "6px 0 18px" }}>{text}</BDialog.Description>}
        {children}
        {className !== "palette" && <Button variant="ghost" size="sm" icon={X} aria-label={W.close} onClick={onClose} />}
      </BDialog.Popup></BDialog.Portal>
    </BDialog.Root>
  );
}
export function Tabs({ tabs, label }: { label: string; tabs: { id: string; label: string; body: ReactNode }[] }) {
  return (
    <BTabs.Root defaultValue={tabs[0]!.id} className="stack">
      <BTabs.List className="tabs" aria-label={label}>{tabs.map((t) => <BTabs.Tab key={t.id} value={t.id}>{t.label}</BTabs.Tab>)}</BTabs.List>
      {tabs.map((t) => <BTabs.Panel key={t.id} value={t.id} className="stack">{t.body}</BTabs.Panel>)}
    </BTabs.Root>
  );
}

export const toasts = BToast.createToastManager();
export function Providers({ children }: { children: ReactNode }) {
  return (
    <CSPProvider disableStyleElements><BTooltip.Provider delay={350}><BToast.Provider toastManager={toasts} timeout={6000}>{children}<Toasts /></BToast.Provider></BTooltip.Provider></CSPProvider>
  );
}
function Toasts() {
  const { toasts: list } = BToast.useToastManager();
  return (
    <BToast.Portal><BToast.Viewport className="toasts">{list.map((t) => (
      <BToast.Root key={t.id} toast={t} className="toast"><div className="grow"><BToast.Title render={<p />} /><BToast.Description render={<small />} /></div>{t.actionProps && <BToast.Action className="btn sm" />}</BToast.Root>
    ))}</BToast.Viewport></BToast.Portal>
  );
}

/* ---- Finding one's way ---- */

export function NavItem({ icon: Icon, label, count, countLabel, here, onClick, keys }: { icon: LucideIcon; label: string; count?: number; countLabel?: string; here?: boolean; onClick(): void; keys?: string }) {
  return <button type="button" className="nav" aria-current={here ? "page" : undefined} onClick={onClick}><Icon aria-hidden />{label}{!!count && <span className="count"><span aria-hidden>{count}</span><span className="sr">{countLabel}</span></span>}{keys && <Kbd>{keys}</Kbd>}</button>;
}

export interface Crumb { id: string; label: string; near?: { id: string; label: string }[] }
/** Where I am. Each part goes there, and the last one opens its neighbours. */
export function Breadcrumb({ path, onGo }: { path: Crumb[]; onGo(id: string): void }) {
  return (
    <nav aria-label={W.where}><ol className="crumbs">{path.map((c, i) => {
      const last = i === path.length - 1;
      return (
        <li key={c.id}>{i > 0 && <ChevronRight aria-hidden />}
          {last && c.near && c.near.length > 1
            ? <Menu label={W.near} trigger={<Button variant="ghost" aria-current="location"><span className="ellipsis">{c.label}</span><ChevronDown aria-hidden /></Button>} items={[{ group: W.near }, ...c.near.map((n) => ({ label: n.label, on: n.id === c.id, onSelect: () => onGo(n.id) }))]} />
            : <Button variant="ghost" aria-current={last ? "location" : undefined} onClick={() => onGo(c.id)}><span className="ellipsis">{c.label}</span></Button>}
        </li>
      );
    })}</ol></nav>
  );
}

export interface Node { id: string; label: string; icon: LucideIcon; alert?: string; children: Node[] }
export function Tree({ nodes, here, path, onGo, label }: { nodes: Node[]; here: string; path: string[]; onGo(id: string): void; label: string }) {
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  useEffect(() => setFolds((f) => ({ ...f, ...Object.fromEntries(path.map((p) => [p, true])) })), [path.join()]); // eslint-disable-line
  const walk = (list: Node[], depth: number): ReactNode => list.map((n) => {
    const open = folds[n.id] ?? depth < 1;
    return (
      <Fragment key={n.id}>
        <div className="node" data-here={n.id === here} style={{ paddingLeft: 2 + depth * 14 }}>
          {n.children.length ? <button type="button" className="fold" aria-expanded={open} aria-label={open ? W.fold(n.label) : W.unfold(n.label)} onClick={() => setFolds({ ...folds, [n.id]: !open })}><ChevronRight aria-hidden /></button> : <span className="fold" />}
          <button type="button" className="go" aria-current={n.id === here ? "location" : undefined} onClick={() => onGo(n.id)}><n.icon aria-hidden /><span className="ellipsis">{n.label}</span>{n.alert && <span className="dot" title={n.alert}><span className="sr">{n.alert}</span></span>}</button>
        </div>
        {open && walk(n.children, depth + 1)}
      </Fragment>
    );
  });
  return <nav aria-label={label} className="tree">{walk(nodes, 0)}</nav>;
}

export interface Command { id: string; label: string; text?: string; icon: LucideIcon; group: string; run(): void }
/** Everything by its name: elements, places and actions. A big world gives a function that finds, best first. */
export function CommandPalette({ open, onClose, commands }: { open: boolean; onClose(): void; commands: Command[] | ((text: string) => Command[]) }) {
  const [q, setQ] = useState(""), [at, setAt] = useState(0), id = useId();
  useEffect(() => { if (open) { setQ(""); setAt(0); } }, [open]);
  const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const found = useMemo(() => (typeof commands === "function" ? commands(q.trim()) : commands.filter((c) => plain(`${c.label} ${c.text ?? ""}`).includes(plain(q.trim())))).slice(0, 40), [commands, q]);
  const run = (c?: Command) => { if (c) { onClose(); c.run(); } };
  return (
    <Dialog open={open} onClose={onClose} title={W.find} className="palette">
      <input autoFocus role="combobox" aria-expanded aria-controls={id} aria-activedescendant={found[at] && `${id}-${at}`} aria-label={W.find} placeholder={W.findText} value={q}
        onChange={(e) => { setQ(e.target.value); setAt(0); }}
        onKeyDown={(e) => {
          const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
          if (by) { e.preventDefault(); const n = (at + by + found.length) % Math.max(found.length, 1); setAt(n); document.getElementById(`${id}-${n}`)?.scrollIntoView({ block: "nearest" }); }
          if (e.key === "Enter") { e.preventDefault(); run(found[at]); }
        }} />
      <ul id={id} role="listbox" aria-label={W.results}>
        {found.map((c, i) => (
          <Fragment key={c.id}>
            {c.group !== found[i - 1]?.group && <li role="presentation" className="muted small" style={{ padding: "8px 9px 4px" }}>{c.group}</li>}
            <li id={`${id}-${i}`} role="option" aria-selected={i === at} className="item" onMouseMove={() => setAt(i)} onClick={() => run(c)}><c.icon aria-hidden /><span className="ellipsis">{c.label}</span>{c.text && <span className="muted small ellipsis" style={{ marginLeft: "auto" }}>{c.text}</span>}</li>
          </Fragment>
        ))}
        {!found.length && <li className="muted" style={{ padding: 16 }}>{W.nothing(q)}</li>}
      </ul>
    </Dialog>
  );
}
