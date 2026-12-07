/** The installed-tree walk behind the audit gate's path-based root fallback (ADR-013 addendum). Pure. */

/**
 * The pieces of `npm ls --all --json` the fallback reads: a tree of installed dependencies. npm
 * lists a package's own dependencies only the first time it appears; every repeat is just
 * `{ version }`, so the fallback looks a repeat's children up by `name@version`.
 */
export interface LsNode {
  version?: string;
  dependencies?: Record<string, LsNode>;
}

/**
 * Fallback for an advisory whose roots npm's `effects` chain does not give (npm lists no direct
 * dependency as affected when the dependent's own range is not flagged): every installed path to
 * `name` in the `npm ls --all` tree, as the direct dependency that path starts at. An entry
 * covers the advisory only if each of these is one of its roots, so one path through any other
 * direct dependency (a workspace included) leaves it uncovered. Nothing found is no roots, which
 * no entry covers. A package installed under an alias (`"x": "npm:tar@7"`) is matched by its key
 * and so is not seen: the limit of reading this tree.
 */
export function pathRootsOf(tree: LsNode | undefined, name: string): string[] {
  const known = new Map<string, LsNode>();
  const index = (nodes: Record<string, LsNode> | undefined): void => {
    for (const [key, node] of Object.entries(nodes ?? {})) {
      if (node.dependencies) known.set(`${key}@${node.version ?? ''}`, node);
      index(node.dependencies);
    }
  };
  index(tree?.dependencies);
  const reaches = (node: LsNode, trail: Set<string>): boolean =>
    Object.entries(node.dependencies ?? {}).some(([child, below]) => {
      if (child === name) return true;
      const key = `${child}@${below.version ?? ''}`;
      if (trail.has(key)) return false; // a cycle adds no new path
      if (trail.size > 200) return true; // far deeper than any real tree: count it, fail closed
      return reaches(
        below.dependencies ? below : (known.get(key) ?? below),
        new Set(trail).add(key),
      );
    });
  const roots = new Set<string>();
  for (const [direct, node] of Object.entries(tree?.dependencies ?? {})) {
    const key = `${direct}@${node.version ?? ''}`;
    if (
      direct === name ||
      reaches(node.dependencies ? node : (known.get(key) ?? node), new Set([key]))
    ) {
      roots.add(direct);
    }
  }
  return [...roots].sort();
}
