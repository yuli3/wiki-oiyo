/** Instances drawn only within reach of the eye, refilled when it has moved far enough to matter. */
import * as THREE from "three";

export interface Reach {
  update(eye: THREE.Vector3): void;
}

/** Keep the full set of `mesh` aside and show those within `radius` metres of the eye (height counts). */
export function reach(mesh: THREE.InstancedMesh, radius: number): Reach {
  const n = mesh.count;
  const sets = [mesh.instanceMatrix, mesh.instanceColor, mesh.geometry.getAttribute("aLook")]
    .filter((a): a is THREE.InstancedBufferAttribute => a instanceof THREE.InstancedBufferAttribute)
    .map((a) => ({ a, all: (a.array as Float32Array).slice(0, n * a.itemSize) }));
  const at = sets[0].all;
  const last = new THREE.Vector3(1e9, 0, 0);
  return {
    update(eye) {
      if (eye.distanceTo(last) < radius * 0.05) return;
      last.copy(eye);
      let k = 0;
      if (eye.y < radius)
        for (let i = 0; i < n; i++) {
          if (Math.hypot(at[i * 16 + 12] - eye.x, eye.y, at[i * 16 + 14] - eye.z) > radius) continue;
          for (const { a, all } of sets) (a.array as Float32Array).set(all.subarray(i * a.itemSize, (i + 1) * a.itemSize), k * a.itemSize);
          k++;
        }
      mesh.count = k;
      mesh.visible = k > 0;
      for (const { a } of sets) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, k * a.itemSize);
        a.needsUpdate = true;
      }
    },
  };
}
