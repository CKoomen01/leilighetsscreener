import { useEffect, useRef } from "react";
import DOMPurify from "dompurify";
import { marked } from "marked";
import { useApp } from "../lib/data.js";
import { LEVEL, finnUrl, lastCut, perSqm } from "../lib/logic.js";
import { date, kr, mill, num, pct, pctAbs } from "../lib/format.js";

export const bilder = Object.values(import.meta.glob("../bilder.json", { eager: true, import: "default" }))[0] || {};

export function Photo({ id, className = "", eager = false, credit = true }) {
  const b = bilder[id];
  if (!b) return null;
  return (
    <figure className={`foto ${className}`}>
      <img src={b.url} alt={b.alt} width={b.w} height={b.h} loading={eager ? "eager" : "lazy"} fetchpriority={eager ? "high" : undefined} style={{ objectPosition: b.fokus }} />
      {credit && <figcaption><a href={b.page} target="_blank" rel="noreferrer">Foto: {b.credit} · {b.license}</a></figcaption>}
    </figure>
  );
}

export function Level({ level, short = false }) {
  if (!level?.lvl) return <span className="nivaa ukjent">{level?.n ? `Bare ${level.n} å sammenligne med` : "Ingen å sammenligne med"}</span>;
  return <span className={`nivaa ${level.lvl}`}>{LEVEL[level.lvl]}{!short && <small>{level.lvl === "normal" ? ` ${pct(level.diff)}` : ` ${pctAbs(level.diff)} ${level.diff < 0 ? "under" : "over"}`}</small>}</span>;
}

export const Heart = ({ on }) => <svg viewBox="0 0 24 24" className={`hjerte ${on ? "paa" : ""}`} aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2Z" /></svg>;

export function SaveButton({ id, text = false }) {
  const { saved, toggleSaved } = useApp();
  const on = saved.includes(id);
  return <button type="button" className={text ? "knapp lys" : "lagre"} aria-pressed={on} aria-label={on ? "Fjern fra lagret" : "Lagre boligen"} onClick={e => { e.stopPropagation(); toggleSaved(id); }}><Heart on={on} />{text && (on ? "Lagret" : "Lagre")}</button>;
}

export function HomeImg({ h }) {
  return h.img ? <img src={h.img} alt={`${h.type} i ${h.addr}`} loading="lazy" onError={e => { e.currentTarget.style.visibility = "hidden"; }} /> : <span className="uten-bilde">Uten bilde</span>;
}

export const facts = h => [h.type, h.sqm && `${num(h.sqm)} m²`, h.bed != null && `${h.bed} sov`, h.year && `bygd ${h.year}`].filter(Boolean).join(" · ");

export function HomeCard({ h, no }) {
  const { open } = useApp();
  const cut = lastCut(h);
  return (
    <li className="kort">
      <div className="kort-bilde"><button type="button" className="flate" tabIndex={-1} aria-hidden="true" onClick={() => open(h.id)}><HomeImg h={h} /></button><SaveButton id={h.id} /></div>
      <p className="kort-meta">{no != null && <b>{String(no).padStart(2, "0")}</b>}<span>{h.sub}</span><Level level={h.level} /></p>
      <h3><button type="button" onClick={() => open(h.id)}>{h.addr}</button></h3>
      <p className="kort-fakta">{facts(h)}</p>
      <p className="kort-pris"><strong>{kr(h.total)}</strong><span>{num(perSqm(h))} kr/m²</span></p>
      {cut && <p className="kutt">Satt ned {pctAbs(cut.drop, 1)} {date(cut.date)}</p>}
    </li>
  );
}

export function HomeRow({ h, no, right }) {
  const { open } = useApp();
  return (
    <li><button type="button" className="rekke" onClick={() => open(h.id)}>
      <span className="rekke-nr">{no}</span><span className="rekke-bilde"><HomeImg h={h} /></span>
      <span className="rekke-navn"><b>{h.addr}</b><small>{h.sub} · {facts(h)}</small></span>
      <span className="rekke-tall">{right || <><b>{mill(h.total)}</b><small><Level level={h.level} /></small></>}</span>
    </button></li>
  );
}

export function Choice({ label, options, value, onChange, multi = false, all }) {
  const on = v => (multi ? value.includes(v) : value === v);
  const click = v => onChange(multi ? (on(v) ? value.filter(x => x !== v) : [...value, v]) : on(v) && all ? "" : v);
  return (
    <fieldset className="rad"><legend>{label}</legend><div className="valg">
      {all && <button type="button" aria-pressed={multi ? !value.length : !value} onClick={() => onChange(multi ? [] : "")}>{all}</button>}
      {options.map(([v, t]) => <button type="button" key={v} aria-pressed={on(v)} onClick={() => click(v)}>{t}</button>)}
    </div></fieldset>
  );
}

export function Dialog({ label, className, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const before = document.activeElement;
    const el = ref.current;
    el.showModal();
    document.body.classList.add("laast");
    return () => { document.body.classList.remove("laast"); el.close(); before?.focus?.(); };
  }, []);
  return <dialog ref={ref} aria-label={label} className={className} onCancel={e => { e.preventDefault(); onClose(); }} onClick={e => e.target === ref.current && onClose()}><div className="dialog-inn">{children}</div></dialog>;
}

export const Markdown = ({ text }) => <div className="md" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(marked.parse(text || "")).replace(/<a /g, '<a target="_blank" rel="noreferrer" ') }} />;
export const Ext = ({ h, children = "Se annonsen på Finn" }) => <a className="knapp" href={finnUrl(h)} target="_blank" rel="noreferrer">{children} ↗</a>;
