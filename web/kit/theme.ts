// The only place that loads a stylesheet. The typeface is Flisk Sans, not the theme's own (the font sheet of the theme is not loaded): kit/flisk-sans.css. kit/show.css is the look of kit/Show.tsx. Neutral is the one theme Astryx maintains (docs/adr/0003-one-shell.md).
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import './flisk-sans.css';
import './show.css';

export { neutralTheme as theme } from '@astryxdesign/theme-neutral/built';
