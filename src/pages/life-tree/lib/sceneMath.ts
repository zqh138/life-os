type Point = { x: number; y: number };
type Vector = Point & { z: number };
type Rect = { left: number; right: number; top: number; bottom: number };

/** Fit actual mesh vertices instead of empty corners of a large crown box. */
export function fitDistance(arrays: ArrayLike<number>[], center: Vector, direction: Vector, verticalFov: number, aspect: number) {
  if (!(aspect > 0) || !(verticalFov > 0 && verticalFov < 180)) throw new RangeError('Invalid camera aspect or field of view');
  const magnitude = Math.hypot(direction.x, direction.y, direction.z);
  const dx = direction.x / magnitude, dy = direction.y / magnitude, dz = direction.z / magnitude;
  const horizontal = Math.hypot(dx, dz);
  if (horizontal < .001) throw new RangeError('A vertical camera has no stable up axis');
  const right = { x: dz / horizontal, z: -dx / horizontal };
  const up = { x: -dy * dx / horizontal, y: horizontal, z: -dy * dz / horizontal };
  const tangent = Math.tan(verticalFov * Math.PI / 360);
  let distance = 20;
  for (const positions of arrays) for (let index = 0; index < positions.length; index += 3) {
    const x = positions[index] - center.x, y = positions[index + 1] - center.y, z = positions[index + 2] - center.z;
    const depth = x * dx + y * dy + z * dz;
    distance = Math.max(distance, depth + Math.abs(x * right.x + z * right.z) / (tangent * aspect * .88), depth + Math.abs(x * up.x + y * up.y + z * up.z) / (tangent * .81));
  }
  return distance * 1.015;
}

const overlaps = (a: Rect, b: Rect) => a.left < b.right + 6 && a.right > b.left - 6 && a.top < b.bottom + 6 && a.bottom > b.top - 6;
export function placeCallout(point: Point, size: { width: number; height: number }, obstacles: Rect[], bounds: { width: number; height: number }): Point {
  for (const [dx, dy] of [[0, 0], [0, -44], [-48, -44], [48, -44], [0, -76], [-72, 0], [72, 0], [0, 76], [-72, 60], [72, 60], [-110, -70], [110, -70], [-110, 70], [110, 70], [0, -120], [0, 120]]) {
    const x = point.x + dx, y = point.y + dy;
    const box = { left: x - size.width / 2, right: x + size.width / 2, top: y - size.height / 2, bottom: y + size.height / 2 };
    if (box.left < 12 || box.right > bounds.width - 12 || box.top < 24 || box.bottom > bounds.height - 42) continue;
    if (!obstacles.some((obstacle) => overlaps(box, obstacle))) return { x, y };
  }
  return point;
}
