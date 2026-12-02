import * as THREE from 'three';
import type { ReefEnvironment, ReefObstacle } from './schooling';

/** Snapshot actual rendered bounds once, including imported plants and clams. */
export function reefHabitat(root: THREE.Group, floor: (x: number, z: number) => number): ReefEnvironment {
  const obstacles: ReefObstacle[] = [], matrix = new THREE.Matrix4(), world = new THREE.Matrix4(), box = new THREE.Box3(), vertex = new THREE.Vector3();
  root.updateWorldMatrix(true, true);
  root.traverse(o => {
    if (!(o instanceof THREE.InstancedMesh)) return;
    o.geometry.computeBoundingBox();
    const local = o.geometry.boundingBox!;
    if (local.max.y - local.min.y < .17) return;
    const material = (Array.isArray(o.material) ? o.material[0] : o.material) as THREE.MeshStandardMaterial;
    const key = material.userData.habitat as string | undefined;
    const kind = key === 'rock' ? 'rock' : o.name.includes('coral') || key === 'sponge' || o.name === 'giant-clams' ? 'coral' : 'plant';
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, matrix); world.multiplyMatrices(o.matrixWorld, matrix); box.copy(local).applyMatrix4(world);
      const x = (box.min.x + box.max.x) * .5, z = (box.min.z + box.max.z) * .5;
      // The diagonal of a rotated bounding box encloses lots of empty water.
      // Adjacent inflated circles used to seal channels that are visibly open.
      // Fit to the actual vertices once at load time, keeping the sway margin.
      let radiusSquared = 0;
      const positions = o.geometry.attributes.position;
      for (let j = 0; j < positions.count; j++) {
        vertex.fromBufferAttribute(positions, j).applyMatrix4(world);
        radiusSquared = Math.max(radiusSquared, (vertex.x - x) ** 2 + (vertex.z - z) ** 2);
      }
      const radius = Math.sqrt(radiusSquared);
      if (radius < .065 || box.max.y - box.min.y < .18) continue;
      obstacles.push({ x, z, radius: radius + (kind === 'plant' ? .14 : .025),
        bottom: box.min.y - .025, top: box.max.y + (kind === 'plant' ? .06 : .025), kind });
    }
  });
  return { obstacles, floor };
}
