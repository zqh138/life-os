import type { Branch } from './types';

/** Physical offshoots inherit their generator parent, not a nearby unrelated bough. */
export function inheritProjects(parents: number[], primary: number[], branches: Branch[]): (Branch | null)[] {
  const owners: (Branch | null)[] = parents.map(() => null);
  primary.forEach((node, index) => { owners[node] = branches[Math.floor(index * branches.length / primary.length)] ?? null; });
  parents.forEach((parent, index) => {
    if (!primary.includes(index) && parent >= 0) owners[index] = owners[parent];
  });
  return owners;
}

/** Many botanical leaves may open one action; only unique record markers count. */
export function foliageMeaning(branch: Branch | null, ordinal: number) {
  if (!branch) return { kind: 'seed' as const };
  const leaf = branch.leaves[ordinal % branch.leaves.length];
  if (leaf) return { kind: 'leaf' as const, branchId: branch.id, id: leaf.id };
  return { kind: 'addLeaf' as const, branchId: branch.id };
}

export type TreePick =
  | { kind: 'seed' }
  | { kind: 'clear' }
  | { kind: 'branch'; id: string }
  | { kind: 'root'; id: string }
  | { kind: 'leaf' | 'fruit'; id: string; branchId: string }
  | { kind: 'addLeaf'; branchId: string };
