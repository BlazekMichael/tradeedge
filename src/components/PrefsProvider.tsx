'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_PREFS, PREFS_KEY, parsePrefs, type Prefs } from '@/lib/prefs';
import { playSfx, type Sfx } from '@/lib/sfx';

interface Ctx extends Prefs {
  setSound: (on: boolean) => void;
  setJersey: (id: string) => void;
  /** Plays the effect if sound is on. */
  play: (kind: Sfx) => void;
}

const PrefsContext = createContext<Ctx>({ ...DEFAULT_PREFS, setSound() {}, setJersey() {}, play() {} });
export const usePrefs = () => useContext(PrefsContext);

const CLICKABLE = '.pixel-btn, .pixel-btn-ghost, .pixel-pill';

/**
 * Remembers sound and jersey choices in this browser (localStorage, never sent anywhere) and gives every
 * button a small blip when sound is on. Starts from the defaults and reads storage after mounting, so the
 * server and browser render the same thing first.
 */
export default function PrefsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const soundRef = useRef(false);

  useEffect(() => {
    try {
      setPrefs(parsePrefs(window.localStorage.getItem(PREFS_KEY)));
    } catch {
      /* storage blocked: stay on defaults */
    }
  }, []);

  useEffect(() => {
    soundRef.current = prefs.sound;
  }, [prefs.sound]);

  const save = useCallback((next: Prefs) => {
    setPrefs(next);
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    } catch {
      /* the choice still applies until the page closes */
    }
  }, []);

  const play = useCallback((kind: Sfx) => {
    if (soundRef.current) playSfx(kind);
  }, []);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const t = e.target instanceof Element ? e.target.closest(CLICKABLE) : null;
      if (t && soundRef.current && !(t as HTMLButtonElement).disabled) playSfx('click');
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  const value = useMemo<Ctx>(
    () => ({
      ...prefs,
      play,
      setSound: (on) => {
        save({ ...prefs, sound: on });
        if (on) playSfx('confirm'); // turning it on is the user gesture the browser needs, and a quick proof it works
      },
      setJersey: (id) => save({ ...prefs, jersey: id }),
    }),
    [prefs, play, save],
  );

  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
}
