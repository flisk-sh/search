// Light or dark, and how the frame is drawn. The frame is the same in every portal (docs/adr/0003-one-shell.md): only the
// "Frame" example of the template changes it, to show what the choice was made from.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Theme, type DefinedTheme } from '@astryxdesign/core/theme';
import { theme } from './theme.ts';

export type Mode = 'system' | 'light' | 'dark';
export interface Frame {
  menu: 'side' | 'top' | 'both';
  background: 'section' | 'wash' | 'surface' | 'elevated';
}
export const FAMILY_FRAME: Frame = { menu: 'side', background: 'elevated' };

const Look = createContext<{ mode: Mode; setMode: (m: Mode) => void; frame: Frame; setFrame: (f: Frame) => void } | null>(null);

/** The theme of the portal, for the parts that draw a light island (Show.tsx). Flisk's without a portal around them. */
const Brand = createContext<DefinedTheme>(theme);
export const useBrand = () => useContext(Brand);

const read = (key: string): Mode => {
  try {
    const kept = localStorage.getItem(key);
    return kept === 'light' || kept === 'dark' ? kept : 'system';
  } catch { return 'system'; }
};

export function LookProvider({ slug, brand = theme, children }: { slug: string; brand?: DefinedTheme; children: ReactNode }) {
  const key = `${slug}_mode`;
  const [mode, setMode] = useState<Mode>(() => read(key));
  const [frame, setFrame] = useState(FAMILY_FRAME);
  useEffect(() => { try { localStorage.setItem(key, mode); } catch { /* storage is blocked: the choice lasts for this visit */ } }, [key, mode]);
  const value = useMemo(() => ({ mode, setMode, frame, setFrame }), [mode, frame]);
  return <Look value={value}><Brand value={brand}><Theme theme={brand} mode={mode}>{children}</Theme></Brand></Look>;
}

export function useLook() {
  const look = useContext(Look);
  if (!look) throw new Error('useLook needs the Portal around it.');
  return look;
}
