/** Positions are local to their branch; actions move with their own wood, not the whole tree. */
export function boughSlots(count: number, archived = false) {
  if (count <= 0) return [];
  return Array.from({ length: archived ? count : 6 }, (_, slot) => {
    const owner = slot % count;
    return { owner, slot, fork: Math.floor(slot / count), forks: Math.floor((5 - owner) / count) + 1 };
  });
}
export function branchPose(index: number) {
  const positions = [
    { side: -1, y: 34, width: 36, angle: 33 },
    { side: 1, y: 37, width: 39, angle: -27 },
    { side: -1, y: 47, width: 40, angle: 12 },
    { side: 1, y: 50, width: 36, angle: -17 },
    { side: -1, y: 60, width: 38, angle: -3 },
    { side: 1, y: 59, width: 40, angle: -3 },
  ];
  return positions[index % positions.length];
}
export function leafPose(index: number) {
  return { x: 43 + (index % 4) * 17, y: index < 4 ? -54 + (index % 2) * 19 : -6 + (index % 2) * 13, angle: index * 29 - 40 };
}
export function labelPose(index: number) {
  const pose = branchPose(index);
  return { x: pose.side === -1 ? 26 : 75, y: pose.y + 5 };
}
export function rootPose(index: number, count: number, strength: number) {
  const side = index % 2 === 0 ? -1 : 1;
  const row = Math.floor(index / 2);
  const layers = Math.max(1, Math.ceil(count / 2));
  const value = Math.max(0, Math.min(100, strength));
  return { side, angle: side * (7 + row * (43 / layers)), width: 27 + value * .18, height: 7 + value * .045 };
}
