// The only place that loads a stylesheet. The typeface is Flisk Sans, not the theme's own (the font sheet of the theme is not loaded): kit/flisk-sans.css. kit/show.css is the look of kit/Show.tsx.
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import './flisk.css';
import './flisk-sans.css';
import './show.css';

// Flisk's own theme, built in flisk-sh/flisk-themes (astryx/): never edit flisk.css or flisk.js here. It is every portal's theme (docs/adr/0012); Neutral's icons stay with it.
export { fliskTheme as theme, fliskTheme } from './flisk.js';
