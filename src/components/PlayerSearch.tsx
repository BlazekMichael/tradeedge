'use client';

import { useId, useMemo, useRef, useState } from 'react';
import { suggestPlayers, type SuggestPlayer } from '@/lib/explorer/suggest';

/**
 * Search box with a pixel-style suggestion list. Type to see matching players, use the arrow keys or the mouse
 * to pick one, and the search runs. It is still a normal text input inside the form, so Enter with no pick
 * searches exactly what was typed.
 */
export default function PlayerSearch({ players, defaultValue = '', name = 'q' }: { players: SuggestPlayer[]; defaultValue?: string; name?: string }) {
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const ref = useRef<HTMLInputElement>(null);
  const listId = useId();

  const matches = useMemo(() => suggestPlayers(players, value), [players, value]);
  const showing = open && matches.length > 0;

  const choose = (p: SuggestPlayer) => {
    setValue(p.name);
    setOpen(false);
    setActive(-1);
    // Let the input show the chosen name, then run the search.
    setTimeout(() => ref.current?.form?.requestSubmit(), 0);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (matches.length === 0 ? -1 : (a + 1) % matches.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (matches.length === 0 ? -1 : (a <= 0 ? matches.length : a) - 1));
    } else if (e.key === 'Enter' && showing && active >= 0) {
      e.preventDefault();
      choose(matches[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
      setActive(-1);
    }
  };

  return (
    <div className="relative">
      <input
        ref={ref}
        name={name}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        placeholder="Search player"
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={showing}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showing && active >= 0 ? `${listId}-${active}` : undefined}
        className="pixel-input w-44 sm:w-56"
      />
      {showing && (
        <ul id={listId} role="listbox" className="absolute left-0 right-0 z-30 mt-1 min-w-[14rem] border-[3px] border-ink bg-[#fff1e8] shadow-[4px_4px_0_var(--ink)]">
          {matches.map((p, i) => (
            <li
              key={`${p.name}-${p.team}-${p.position}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // mouse down, not click: the input's blur would close the list before a click lands
              onMouseDown={(e) => {
                e.preventDefault();
                choose(p);
              }}
              onMouseEnter={() => setActive(i)}
              className={`flex cursor-pointer items-baseline justify-between gap-3 px-2 py-1 text-base ${i === active ? 'bg-[#1d2b53] text-[#fff1e8]' : ''}`}
            >
              <span className="truncate">{p.name}</span>
              <span className="shrink-0 text-sm opacity-70">{p.position}{p.team ? ` · ${p.team}` : ''}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
