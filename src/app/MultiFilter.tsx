"use client";
import { useRef, useState } from "react";

export default function MultiFilter({ label, value, options, onChange, onApply, busy = false, loading = false }: { label: string; value: string; options: Array<[string,string]>; onChange: (value:string)=>void; onApply?:()=>void; busy?:boolean; loading?:boolean }) {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const [query,setQuery]=useState("");
  const selected = value.split(",").map((item)=>item.trim()).filter(Boolean);
  const selectedSet = new Set(selected);
  const visibleOptions = options.filter(([,labelText])=>labelText.toLowerCase().includes(query.trim().toLowerCase()));
  const allVisibleSelected = visibleOptions.length > 0 && visibleOptions.every(([option])=>selectedSet.has(option));
  function toggle(option: string) {
    const next = new Set(selectedSet);
    if (next.has(option)) next.delete(option);
    else next.add(option);
    onChange([...next].join(","));
  }
  function toggleAllVisible() {
    const next = new Set(selectedSet);
    visibleOptions.forEach(([option])=>allVisibleSelected ? next.delete(option) : next.add(option));
    onChange([...next].join(","));
  }
  return <details className="multi-filter" ref={detailsRef} onToggle={(event)=>{
    if (!event.currentTarget.open) return;
    document.querySelectorAll<HTMLDetailsElement>("details.multi-filter[open]").forEach((item)=>{
      if (item!==event.currentTarget)item.removeAttribute("open");
    });
  }}>
    <summary>{selected.length ? `${label} (${selected.length} selected)` : `All ${label}`}</summary>
    <div className="multi-filter-menu">
      <header><b>{label}</b><span><button type="button" onClick={(event)=>{event.preventDefault();toggleAllVisible();}}>{allVisibleSelected?"Clear all":query?"Select shown":"Select all"}</button>{selected.length&&!allVisibleSelected?<button type="button" onClick={(event)=>{event.preventDefault();onChange("");}}>Clear</button>:null}</span></header>
      <input className="dropdown-search" placeholder={`Search ${label.toLowerCase()}…`} value={query} onChange={(event)=>setQuery(event.target.value)}/>
      <div>{visibleOptions.map(([option,labelText])=><label key={option}><input type="checkbox" checked={selectedSet.has(option)} onChange={()=>toggle(option)}/><span>{labelText}</span></label>)}{!visibleOptions.length?<p className="dropdown-empty">{loading ? "Updating choices…" : "No matching options"}</p>:null}</div>
      {onApply?<footer><button type="button" disabled={busy} onClick={(event)=>{event.preventDefault();event.stopPropagation();detailsRef.current?.removeAttribute("open");setQuery("");onApply();}}>{busy?"Applying…":"Apply filters"}</button></footer>:null}
    </div>
  </details>;
}
