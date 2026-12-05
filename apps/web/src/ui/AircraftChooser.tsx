import { useEffect, useRef, useState } from 'react';
import { aircraftName, matchingAircraft, type AircraftEntry } from '../traffic/identity';
import { Icon } from './Icon';

export function AircraftChooser({ entries, selected, choose, live }: {
  entries: readonly AircraftEntry[]; selected: string; choose: (id: string) => void; live: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const matches = open ? matchingAircraft(entries, query) : [];
  useEffect(() => { if (open) input.current?.focus(); }, [open]);

  function close() {
    setOpen(false);
    setQuery('');
    button.current?.focus();
  }

  function activate(id: string) {
    choose(id);
    close();
  }

  return <div className="aircraft-picker">
    <label className="chooser">
      <Icon name="plane" /><span className="sr">{live ? 'Choose aircraft' : 'Choose demo aircraft'}</span>
      <select value={selected} onChange={event => choose(event.target.value)}>
        <option value="">Aircraft</option>
        {entries.map(entry => <option key={entry.id} value={entry.id}>{entry.callsign ?? entry.id}</option>)}
      </select>
    </label>
    <button ref={button} type="button" className="aircraft-search-toggle" aria-label="Search aircraft"
      aria-expanded={open} aria-controls="aircraft-search" onClick={() => {
        if (open) close();
        else setOpen(true);
      }}><Icon name="search" /></button>
    {open && <form id="aircraft-search" className="aircraft-search" onSubmit={event => {
      event.preventDefault();
      if (matches.length === 1) activate(matches[0].id);
    }} onKeyDown={event => {
      if (event.key === 'Escape') { event.stopPropagation(); close(); }
    }} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== button.current) {
        setOpen(false);
        setQuery('');
      }
    }}>
      <input ref={input} type="search" value={query} onChange={event => setQuery(event.target.value)}
        aria-label="Callsign, type, operator or registration" placeholder="Callsign, type or registration" />
      {matches.length === 0 ? <p>No aircraft found</p> : <ul aria-label="Matching aircraft">
        {matches.slice(0, 10).map(entry => <li key={entry.id}><button type="button" onClick={() => activate(entry.id)}>
          <strong>{entry.callsign ?? entry.id}</strong>
          <span>{aircraftName(entry.identity?.typeCode) ?? entry.identity?.typeCode ?? entry.identity?.registration}</span>
        </button></li>)}
      </ul>}
      {matches.length > 10 && <p>{matches.length} matches · type to narrow</p>}
    </form>}
  </div>;
}
