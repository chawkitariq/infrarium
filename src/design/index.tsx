// The Infrarium components. Behaviour and keyboard come from Base UI, looks from ds.css and tokens.css.
// A screen uses these and never styles a button, a field or a menu itself.
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { Toggle } from "@base-ui/react/toggle";
import { Tooltip as BTooltip } from "@base-ui/react/tooltip";
import { ChevronRight, LoaderCircle, type LucideIcon } from "lucide-react";
import { CSPProvider } from "@base-ui/react/csp-provider";
import type { ButtonHTMLAttributes, ReactElement, ReactNode, Ref } from "react";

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

export function Tooltip({ text, side = "top", children }: { text: string; side?: "top" | "bottom" | "left" | "right"; children: ReactElement<Record<string, unknown>> }) {
  return (
    <BTooltip.Root>
      <BTooltip.Trigger render={children} />
      <BTooltip.Portal><BTooltip.Positioner className="positioner" side={side} sideOffset={7}>
        <BTooltip.Popup className="tip">{text}</BTooltip.Popup>
      </BTooltip.Positioner></BTooltip.Portal>
    </BTooltip.Root>
  );
}

/** An icon alone always has a name, shown on hover. */
export function IconButton({ label, side, variant = "ghost", ...rest }: Omit<ButtonProps, "children"> & { label: string; side?: "top" | "bottom" | "left" | "right"; icon: LucideIcon }) {
  return <Tooltip text={label} side={side}><Button variant={variant} aria-label={label} {...rest} /></Tooltip>;
}

/* ---- Choices ---- */

export interface Option<T extends string> { value: T; label: string; icon?: LucideIcon }

/** Two to four exclusive views of the same thing. */
export function Segmented<T extends string>({ label, value, options, onChange, full }: { label: string; value: T; options: Option<T>[]; onChange(v: T): void; full?: boolean }) {
  return (
    <ToggleGroup aria-label={label} className={cx("segmented", full && "full")} value={[value]} onValueChange={(v) => v[0] && onChange(v[0] as T)}>
      {options.map((o) => <Toggle key={o.value} value={o.value}>{o.icon && <o.icon aria-hidden />}{o.label}</Toggle>)}
    </ToggleGroup>
  );
}

/* ---- Facts ---- */

export type Tone = "agent" | "warn" | "danger" | "ok";
export const Badge = ({ tone, icon: Icon, children }: { tone?: Tone; icon?: LucideIcon; children: ReactNode }) => <span className={cx("badge", tone)}>{Icon && <Icon aria-hidden />}{children}</span>;
export const Facts = ({ rows }: { rows: [string, ReactNode][] }) => <dl className="kv">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
export const Banner = ({ tone, icon: Icon, children, action }: { tone?: Tone; icon?: LucideIcon; children: ReactNode; action?: ReactNode }) => <div className={cx("banner", tone)}>{Icon && <Icon aria-hidden />}<p className="grow">{children}</p>{action}</div>;
export const More = ({ title, children }: { title: string; children: ReactNode }) => <details><summary><ChevronRight aria-hidden />{title}</summary>{children}</details>;

/* ---- Around the app ---- */

export function Providers({ children }: { children: ReactNode }) {
  return (
    <CSPProvider disableStyleElements><BTooltip.Provider delay={350}>{children}</BTooltip.Provider></CSPProvider>
  );
}
