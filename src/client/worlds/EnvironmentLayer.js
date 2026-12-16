/**
 * EnvironmentLayer — owns the Three.js scene subset produced by WorldComposer.
 *
 * Lifecycle: sync(plan) swaps the root group, update(camera, dt) follows the
 * camera with the horizon and animates optional motes, dispose() removes the
 * group and frees only the GPU resources it owns.
 */
(function () {
    'use strict';

    class EnvironmentLayer {
        constructor(options) {
            const opts = options || {};
            this.scene = opts.scene || null;
            this.three = opts.three || null;
            this.webgl = opts.webgl || null;
            this.root = null;
            this.horizon = null;
            this.ambient = null;
            this.plan = null;
            this.stats = null;
            this.elapsed = 0;
        }

        /**
         * Install a WorldPlan. Re-syncing the same plan key is a no-op.
         * Returns a copy of the environment stats, or null when plan is null.
         */
        sync(plan) {
            if (!plan || !plan.key) {
                this.dispose();
                return null;
            }
            if (this.plan && this.plan.key === plan.key) {
                return this.getStats();
            }
            if (!this.scene || !this.three) {
                throw new Error('EnvironmentLayer requires a scene and THREE');
            }
            if (!window.EnvironmentGeometry) {
                throw new Error('EnvironmentGeometry is unavailable');
            }

            this.dispose();
            const startedAt = (typeof performance !== 'undefined' ? performance.now() : Date.now());
            const built = window.EnvironmentGeometry.build(this.three, plan, this.webgl);
            this.root = built.root;
            this.horizon = built.horizon;
            this.ambient = built.ambient;
            this.plan = plan;
            this.elapsed = 0;
            this.scene.add(this.root);
            const endedAt = (typeof performance !== 'undefined' ? performance.now() : Date.now());
            this.stats = Object.assign({}, built.stats, {
                key: plan.key,
                buildMs: Math.round((endedAt - startedAt) * 10) / 10
            });
            return this.getStats();
        }

        update(camera, deltaSeconds) {
            if (!this.root || !camera) return;
            const dt = Math.max(0, Math.min(0.1, Number(deltaSeconds) || 0));
            this.elapsed += dt;

            if (this.horizon) {
                this.horizon.position.x = camera.position.x;
                this.horizon.position.z = camera.position.z;
            }

            if (this.ambient) {
                const data = this.ambient.userData.ambient;
                if (data) {
                    const attribute = this.ambient.geometry.attributes.position;
                    const array = attribute.array;
                    const camX = camera.position.x;
                    const camZ = camera.position.z;
                    const snow = data.motion === 'snow';
                    const fall = snow ? this.elapsed * (data.fallSpeed || 24) : 0;
                    const topY = snow ? (data.topY || 300) : 0;
                    const bottomY = snow ? (data.bottomY || 18) : 0;
                    const range = snow ? Math.max(1, topY - bottomY) : 0;
                    for (let i = 0; i < data.count; i++) {
                        let x = (data.baseX[i] - camX) % data.spanX;
                        if (x < 0) x += data.spanX;
                        let z = (data.baseZ[i] - camZ) % data.spanZ;
                        if (z < 0) z += data.spanZ;
                        let y;
                        if (snow) {
                            x += Math.sin(this.elapsed * 0.17 + data.phase[i]) * 7;
                            z += Math.cos(this.elapsed * 0.13 + data.phase[i] * 1.3) * 5;
                            y = data.baseY[i] - fall;
                            y = bottomY + ((((y - bottomY) % range) + range) % range);
                        } else {
                            y = data.baseY[i] +
                                Math.sin(this.elapsed * 0.55 + data.phase[i]) * 9 +
                                Math.sin(this.elapsed * 0.21 + data.phase[i] * 1.73) * 5;
                        }
                        array[i * 3] = x - data.spanX / 2;
                        array[i * 3 + 1] = y;
                        array[i * 3 + 2] = z - data.spanZ / 2;
                    }
                    attribute.needsUpdate = true;
                    this.ambient.position.set(camX, 0, camZ);
                }
            }
        }

        getStats() {
            return this.stats ? Object.assign({}, this.stats) : null;
        }

        dispose() {
            if (!this.root || !this.scene) {
                this.root = null;
                this.horizon = null;
                this.ambient = null;
                this.plan = null;
                this.stats = null;
                return;
            }
            this.scene.remove(this.root);
            const geometries = new Set();
            const materials = new Set();
            const textures = new Set();
            this.root.traverse((object) => {
                if (object.geometry) geometries.add(object.geometry);
                if (object.material) {
                    const list = Array.isArray(object.material) ? object.material : [object.material];
                    list.forEach((material) => {
                        materials.add(material);
                        if (material.map) textures.add(material.map);
                    });
                }
            });
            textures.forEach((texture) => {
                if (texture && typeof texture.dispose === 'function') texture.dispose();
            });
            materials.forEach((material) => {
                if (material && typeof material.dispose === 'function') material.dispose();
            });
            geometries.forEach((geometry) => {
                if (geometry && typeof geometry.dispose === 'function') geometry.dispose();
            });
            this.root = null;
            this.horizon = null;
            this.ambient = null;
            this.plan = null;
            this.stats = null;
        }
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = EnvironmentLayer;
    } else {
        window.EnvironmentLayer = EnvironmentLayer;
    }
})();
