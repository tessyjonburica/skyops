// Oxlint JS plugin with SkyOps' own rules from CLAUDE.md:
// - module-boundaries: the modular-monolith boundary (below);
// - no-wall-clock: no `new Date()` / `Date.now()` for business time in modules and jobs.
//
// module-boundaries:
// A file in src/modules/<a>/ may import from src/modules/<b>/ (b ≠ a) only through
// that module's public index (src/modules/<b>/index.ts), never its internals.
import path from 'node:path';

const MODULES_SEGMENT = `${path.sep}src${path.sep}modules${path.sep}`;

/** Returns { root, name, rest } for a path inside src/modules, or null. */
function moduleOf(file) {
  const at = file.lastIndexOf(MODULES_SEGMENT);
  if (at === -1) return null;
  const root = file.slice(0, at + MODULES_SEGMENT.length);
  const [name, ...rest] = file.slice(root.length).split(path.sep);
  return name ? { root, name, rest: rest.join('/') } : null;
}

const PUBLIC_ENTRIES = new Set(['', 'index', 'index.js', 'index.ts']);

const rule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        "Disallow importing another module's internals; go through its public index.",
    },
    messages: {
      internal:
        "'{{from}}' imports '{{source}}', an internal file of module '{{to}}'. Import from '{{to}}/index.js' instead.",
    },
  },
  create(context) {
    const filename = context.physicalFilename ?? context.filename;
    const self = moduleOf(path.resolve(filename));
    if (!self) return {};

    function check(node) {
      const source = node.source?.value;
      if (typeof source !== 'string' || !source.startsWith('.')) return;
      const target = moduleOf(path.resolve(path.dirname(filename), source));
      if (!target || target.root !== self.root || target.name === self.name)
        return;
      if (PUBLIC_ENTRIES.has(target.rest)) return;
      context.report({
        node: node.source,
        messageId: 'internal',
        data: { from: self.name, to: target.name, source },
      });
    }

    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: check,
    };
  },
};

/**
 * Business time comes from the injected Clock (CLOCK), so the simulation clock and replay work.
 * In src/modules and src/jobs, `new Date()` with no argument and `Date.now()` read the wall clock
 * and are errors. `new Date(value)` (parsing or copying) is fine. Tests are exempt.
 */
const noWallClock = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow reading the wall clock in modules and jobs; inject CLOCK instead.',
    },
    messages: {
      wallClock:
        '{{call}} reads the wall clock. Use the injected CLOCK (clock.now()) for business time.',
    },
  },
  create(context) {
    const file = path.resolve(context.physicalFilename ?? context.filename);
    const inScope =
      (file.includes(MODULES_SEGMENT) ||
        file.includes(`${path.sep}src${path.sep}jobs${path.sep}`)) &&
      !/\.(spec|test|db-spec|e2e-spec)\.ts$/.test(file);
    if (!inScope) return {};
    const isDate = (node) =>
      node?.type === 'Identifier' && node.name === 'Date';
    return {
      NewExpression(node) {
        if (isDate(node.callee) && node.arguments.length === 0) {
          context.report({
            node,
            messageId: 'wallClock',
            data: { call: 'new Date()' },
          });
        }
      },
      CallExpression(node) {
        const c = node.callee;
        if (
          c?.type === 'MemberExpression' &&
          isDate(c.object) &&
          c.property?.type === 'Identifier' &&
          c.property.name === 'now'
        ) {
          context.report({
            node,
            messageId: 'wallClock',
            data: { call: 'Date.now()' },
          });
        }
      },
    };
  },
};

export default {
  meta: { name: 'skyops' },
  rules: { 'module-boundaries': rule, 'no-wall-clock': noWallClock },
};
