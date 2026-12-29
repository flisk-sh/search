// The rules behind "100% Astryx": no HTML, no styles of our own, no other UI library (docs/adr/0002-only-astryx.md).
// They have no options. Four files of the kit may use one thing more: Chart.tsx Recharts, Window.tsx a frame, Map.tsx a place for each point and lines, and Show.tsx class names on plain boxes (docs/adr/0006). And eslint.config.js switches off eslint-disable comments.

const HTML = 'Use an Astryx component. HTML is not allowed in a portal: run `bunx astryx search <what you need>`.';
const isMap = (context) => /(^|[\\/])kit[\\/]Map\.tsx$/.test(context.filename);
const isShow = (context) => /(^|[\\/])kit[\\/]Show\.tsx$/.test(context.filename);
const nameOf = (node) => (node?.type === 'JSXMemberExpression' ? nameOf(node.property) : node?.type === 'JSXNamespacedName' ? node.name.name : node?.name);
const keyOf = (node) => (node?.computed ? node.property?.value : node?.property?.name);

/** True when an expression can be a tag name written as text: 'div', open ? 'a' : 'span', x || 'p'. */
function hasText(node) {
  if (!node) return false;
  if (node.type === 'Literal') return typeof node.value === 'string';
  if (node.type === 'TemplateLiteral') return true;
  if (node.type === 'ConditionalExpression') return hasText(node.consequent) || hasText(node.alternate);
  if (node.type === 'LogicalExpression') return hasText(node.left) || hasText(node.right);
  if (node.type === 'TSAsExpression' || node.type === 'TSSatisfiesExpression' || node.type === 'TSNonNullExpression') return hasText(node.expression);
  return false;
}

function findVariable(scope, name) {
  for (let s = scope; s; s = s.upper) if (s.set.has(name)) return s.set.get(name);
  return null;
}

const noHtml = {
  meta: { type: 'problem', schema: [], messages: { html: HTML } },
  create(context) {
    const report = (node) => context.report({ node, messageId: 'html' });
    return {
      JSXOpeningElement(node) {
        const name = nameOf(node.name);
        if (name === 'iframe' && /kit[\\/]Window\.tsx$/.test(context.filename)) return;
        if (isMap(context) && ['div', 'svg', 'line'].includes(name)) return;
        if (isShow(context) && ['div', 'span', 'p', 'a', 'img'].includes(name)) return;
        if (/^[a-z]/.test(name)) return report(node);
        // const Tag = 'div'; <Tag />
        if (node.name.type !== 'JSXIdentifier') return;
        const made = findVariable(context.sourceCode.getScope(node), name)?.defs.some((d) => d.type === 'Variable' && hasText(d.node.init));
        if (made) report(node);
      },
      JSXAttribute(node) {
        const name = nameOf(node.name);
        const value = node.value?.type === 'JSXExpressionContainer' ? node.value.expression : node.value;
        if (name === 'dangerouslySetInnerHTML' || name === 'srcDoc' || (name === 'as' && hasText(value))) report(node);
      },
      Property(node) {
        if ((node.key.name ?? node.key.value) === 'dangerouslySetInnerHTML') report(node);
      },
      CallExpression(node) {
        const { callee } = node;
        const name = callee.type === 'MemberExpression' ? keyOf(callee) : callee.name;
        if (['jsx', 'jsxs', 'createElement', 'createElementNS'].includes(name) && (hasText(node.arguments[0]) || callee.object?.name === 'document')) report(node);
        if (['insertAdjacentHTML', 'setHTMLUnsafe', 'setHTML', 'parseFromString', 'createContextualFragment'].includes(name)) report(node);
        if (callee.object?.name === 'document' && ['write', 'writeln'].includes(name)) report(node);
      },
      AssignmentExpression(node) {
        if (node.left.type === 'MemberExpression' && ['innerHTML', 'outerHTML'].includes(keyOf(node.left))) report(node);
      },
    };
  },
};

const noOwnStyle = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      prop: '"{{name}}" is a style of our own. Use the component\'s own props (variant, size, gap, padding, color) or another component.',
      sheet: 'No stylesheet of our own. The Astryx sheets and the three sheets of the kit are loaded once, in kit/theme.ts. A theme of the portal\'s own is loaded in portal.config.tsx.',
    },
  },
  create(context) {
    const prop = (node, name) => { if ((name === 'style' && isMap(context)) || (name === 'className' && isShow(context))) return; if (/^(className|style|xstyle)$|(ClassName|Style|Xstyle)$/.test(name) && name !== 'listStyle') context.report({ node, messageId: 'prop', data: { name } }); };
    const sheet = (node) => {
      const from = node.source?.value;
      if (typeof from !== 'string') return;
      const inKit = (from.startsWith('@astryxdesign/') || ['./flisk.css', './flisk-sans.css', './show.css'].includes(from)) && /kit[\\/]theme\.ts$/.test(context.filename);
      // A portal with a theme of its own loads that theme's sheet next to the config that names it (docs/adr/0011).
      const ownTheme = /^@astryxdesign\/theme-[a-z0-9]+\/theme\.css$/.test(from) && /(^|[\\/])portal\.config\.tsx$/.test(context.filename);
      const ours = /\.(css|scss|sass|less|styl)(\?|$)/.test(from) && !(inKit || ownTheme);
      if (ours) context.report({ node, messageId: 'sheet' });
    };
    return {
      JSXAttribute: (node) => prop(node, nameOf(node.name)),
      ImportDeclaration: sheet,
      ImportExpression: sheet,
    };
  },
};

const ALLOWED = [/^\.{1,2}\//, /^react(\/jsx-runtime)?$/, /^react-dom\/client$/, /^@astryxdesign\/core(\/|$)/, /^@astryxdesign\/theme-[a-z0-9]+(\/|$)/, /^@heroicons\/react\/24\/(outline|solid)$/];
const onlyAstryx = {
  meta: { type: 'problem', schema: [], messages: { other: '"{{from}}" is not part of the kit. Screens are made of Astryx and Heroicons only; charts come from kit/Chart.' } },
  create(context) {
    const check = (node) => {
      const from = node.source?.value;
      if (typeof from !== 'string' || ALLOWED.some((a) => a.test(from))) return;
      if (from === 'recharts' && /kit[\\/]Chart\.tsx$/.test(context.filename)) return;
      context.report({ node, messageId: 'other', data: { from } });
    };
    return { ImportDeclaration: check, ImportExpression: check, ExportNamedDeclaration: check, ExportAllDeclaration: check };
  },
};

export default { meta: { name: 'astryx-only' }, rules: { 'no-html': noHtml, 'no-own-style': noOwnStyle, 'only-astryx': onlyAstryx } };
