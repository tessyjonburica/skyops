// Oxlint JS plugin: enforces the modular-monolith boundary from CLAUDE.md.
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

export default {
  meta: { name: 'skyops' },
  rules: { 'module-boundaries': rule },
};
