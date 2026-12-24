// v0.25.0 (T2) one choice of a few in a dropdown, in place of a row of buttons.
export type DropValue = string | number | null;

export function DropField({ label, value, opts, onPick }: {
  label: string;
  /** undefined: the ones picked have several */
  value: DropValue | undefined;
  opts: { v: DropValue; label: string }[];
  onPick: (v: DropValue) => void;
}) {
  const i = value === undefined ? -1 : opts.findIndex((o) => o.v === value);
  return (
    <label className="dispsel" data-field={label}>
      <span>{label}</span>
      <select className="input sm" value={i} onChange={(e) => onPick(opts[Number(e.target.value)].v)}>
        {i < 0 && <option value={-1} hidden>Multiple values</option>}
        {opts.map((o, n) => <option key={String(o.v)} value={n}>{o.label}</option>)}
      </select>
    </label>
  );
}
