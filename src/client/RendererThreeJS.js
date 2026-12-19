class RendererThreeJS extends Renderer3D {
    static isSupported() {
        if (typeof RendererThreeJS._supportResult === 'boolean') {
            return RendererThreeJS._supportResult;
        }
        if (!window.THREE || !document.getElementById('worldCanvas3D') || !document.getElementById('worldCanvasRecovery')) return false;
        const probe = document.createElement('canvas');
        try {
            RendererThreeJS._supportProbeCount = (RendererThreeJS._supportProbeCount || 0) + 1;
            const context = probe.getContext('webgl2') || probe.getContext('webgl');
            RendererThreeJS._supportResult = !!context;
            if (context) {
                const loseContext = context.getExtension('WEBGL_lose_context');
                if (loseContext) loseContext.loseContext();
            }
        } catch (error) {
            RendererThreeJS._supportResult = false;
        } finally {
            probe.width = 1;
            probe.height = 1;
        }
        return RendererThreeJS._supportResult;
    }

    constructor(canvas, ctx, assets, options = {}) {
        super(canvas, ctx, assets);
        if (!RendererThreeJS.isSupported()) {
            throw new Error('Three.js/WebGL runtime is unavailable');
        }

        this.viewMode = options.viewMode || 'third-person';
        this.cameraProfile = options.cameraProfile || 'chase';
        this.worldCanvas = document.getElementById('worldCanvas3D');
        this.recoveryCanvas = document.getElementById('worldCanvasRecovery');
        this.recoveryCtx = this.recoveryCanvas.getContext('2d', { alpha: false });
        this.three = window.THREE;
        this.scene = new this.three.Scene();
        this.scene.background = new this.three.Color(0x91cce8);
        this.scene.fog = new this.three.Fog(0x91cce8, 620, 1450);
        this.camera3D = new this.three.PerspectiveCamera(70, 4 / 3, 4, 2200);
        this.webgl = new this.three.WebGLRenderer({
            canvas: this.worldCanvas,
            antialias: false,
            alpha: false,
            powerPreference: 'high-performance'
        });
        this.webgl.setPixelRatio(1);
        this.webgl.outputColorSpace = this.three.SRGBColorSpace;
        this.webgl.toneMapping = this.three.ACESFilmicToneMapping;
        this.webgl.toneMappingExposure = 1.3;
        this.webgl.shadowMap.enabled = false;
        this.gpuInfo = this._detectGpuInfo();
        const searchParams = new URLSearchParams(window.location.search);
        this.diagnosticsEnabled = searchParams.get('debug3d') === '1';
        this.requestedBiomeParam = searchParams.get('biome');
        this.requestedThemeParam = searchParams.get('theme');

        this.wallMesh = null;
        this.wallRoofMesh = null;
        this.cityWindowMesh = null;
        this.cityDoorMesh = null;
        this.cityRoadMesh = null;
        this.cityFacadeBatches = [];
        this.cityGableRoofMesh = null;
        this.cityGableEndMesh = null;
        this.wallSource = null;
        this.wallTheme = null;
        this.wallRevision = 0;
        this.cameraWallCells = new Set();
        this.cameraWallCellSize = 25;
        this.floor = null;
        this.legacyGrid = null;
        this.environmentLayer = null;
        this.environmentPlan = null;
        this.environmentBiomeId = null;
        this.environmentWallsSource = null;
        this.entityMaps = {
            players: new Map(),
            monsters: new Map(),
            bullets: new Map(),
            healing: new Map(),
            collectibles: new Map(),
            npcs: new Map()
        };
        this.materials = new Map();
        this.geometries = new Map();
        this.elapsed = 0;
        this.lastFrameAt = performance.now();
        this.cameraInitialized = false;
        this.lastCameraPlayerPosition = null;
        this.cameraTarget = new this.three.Vector3();
        this.cameraFraming = { nearestMonsterId: null, nearestMonsterDistance: null };
        this.webglContextLost = false;
        this.contextLossCount = 0;
        this.contextRestoreCount = 0;
        this.lastContextEventAt = null;
        this.contextEventHistory = [];
        this.contextRestorePending = false;
        this.recoverySnapshotReady = false;
        this.recoverySnapshotCapturePending = false;
        this.lastRecoverySnapshotAt = -Infinity;
        this.recoverySnapshotSignature = null;
        this.recoverySnapshotCandidate = null;
        this.recoverySnapshotCandidateSince = 0;
        this.recoverySnapshotSettleMs = 350;
        this.recoverySnapshotCount = 0;
        this.assetManifest = null;
        this.assetPrototypes = new Map();
        this.assetLoadFailures = new Map();
        this.assetLoading = new Map();
        this.assetManifestPromise = null;
        this.animationMixers = new Set();
        this.assetRevision = 0;
        this.shotTracers = [];
        this.maxShotTracers = 6;
        this.eyeHeight = 54;
        this.aimFeedback = { type: 'neutral', until: 0, distance: null, targetId: null, targetType: null, point: null };

        this._createEnvironment();
        if (window.EnvironmentLayer && window.EnvironmentGeometry) {
            this.environmentLayer = new window.EnvironmentLayer({
                scene: this.scene,
                three: this.three,
                webgl: this.webgl
            });
        }
        this._installContextRecovery();
        this._installVisibilityBridge();
        this._syncCanvasLayers();

        this.gltfLoader = window.GLTFLoader ? new window.GLTFLoader() : null;
        this._loadAssetManifest().then(() => this._ensureAuthoredAsset('player.default'));
        window.lowPoly3DRenderer = this;
        window.render_game_to_text = () => JSON.stringify(this.debugState || {
            mode: 'low-poly-3d',
            status: 'initializing',
            coordinates: 'game x maps to world x; game y maps to world z'
        });
    }

    drawGame(gameState, player, playerCode, monsters, healingPoints, camera, uiState, inventoryState, walls, screenShake = { x: 0, y: 0 }, damageNumbers = [], deathParticles = [], mouseX = null, mouseY = null) {
        if (this.webglContextLost) {
            this._syncCanvasLayers();
            this.clear();
            this._drawInterfaceLayer(gameState, player, monsters, camera, uiState, inventoryState, mouseX, mouseY);
            this._publishContextRecoveryState(gameState, player, monsters, healingPoints);
            return;
        }
        this._syncCanvasLayers();
        this.clear();

        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0, (now - this.lastFrameAt) / 1000));
        this.lastFrameAt = now;
        this.elapsed += dt;

        this._syncWorld({
            gameState: gameState || {},
            player,
            playerCode,
            monsters: monsters || [],
            healingPoints: healingPoints || [],
            walls: walls || [],
            uiState: uiState || {},
            screenShake: screenShake || { x: 0, y: 0 }
        });
        if (this.environmentLayer && this.environmentPlan) {
            this.environmentLayer.update(this.camera3D, dt);
        }
        this._updateShotTracers(now);
        this.animationMixers.forEach((mixer) => mixer.update(dt));
        this.webgl.render(this.scene, this.camera3D);
        this._captureRecoverySnapshot(now, player);
        this._completePendingContextRestore();
        this._publishStats();
        this._publishDebugState(gameState, player, monsters, healingPoints);

        this._drawInterfaceLayer(gameState, player, monsters, camera, uiState, inventoryState, mouseX, mouseY);
    }

    _drawInterfaceLayer(gameState, player, monsters, camera, uiState, inventoryState, mouseX, mouseY) {
        if (uiState.startHereSummaryVisible) {
            this.drawStartHereSummaryModal(uiState.startHereSummaryState);
            this._drawRendererDiagnostics();
            return;
        }
        if (uiState.gameOverModalVisible) {
            this.drawGameOverModal(this.canvas, uiState.finalStats, uiState.restartButtonRect);
            this._drawRendererDiagnostics();
            return;
        }

        this._drawInterface(gameState, player, monsters, camera, uiState, inventoryState, mouseX, mouseY);
        this._drawShotTracerOverlay();
        this._drawRendererDiagnostics();
    }

    _drawShotTracerOverlay() {
        if (!this.shotTracers.length || !this.camera3D) return;
        this.ctx.save();
        this.ctx.globalCompositeOperation = 'lighter';
        for (const tracer of this.shotTracers) {
            const projected = tracer.group.position.clone().project(this.camera3D);
            if (projected.z < -1 || projected.z > 1) continue;
            const x = (projected.x * 0.5 + 0.5) * Viewport.width;
            const y = (-projected.y * 0.5 + 0.5) * Viewport.height;
            if (x < -20 || x > Viewport.width + 20 || y < -20 || y > Viewport.height + 20) continue;
            const pulse = 1 + Math.sin((tracer.progress || 0) * Math.PI * 6) * 0.12;
            const radius = 11 * pulse;
            const glow = this.ctx.createRadialGradient(x, y, 0, x, y, radius * 2.1);
            glow.addColorStop(0, 'rgba(255, 255, 240, 1)');
            glow.addColorStop(0.28, 'rgba(255, 231, 92, 0.98)');
            glow.addColorStop(0.62, 'rgba(255, 151, 24, 0.62)');
            glow.addColorStop(1, 'rgba(255, 116, 12, 0)');
            this.ctx.fillStyle = glow;
            this.ctx.beginPath();
            this.ctx.arc(x, y, radius * 2.1, 0, Math.PI * 2);
            this.ctx.fill();
            this.ctx.fillStyle = '#fffce5';
            this.ctx.beginPath();
            this.ctx.arc(x, y, radius * 0.52, 0, Math.PI * 2);
            this.ctx.fill();
        }
        this.ctx.restore();
    }

    _loadAssetManifest() {
        if (this.assetManifestPromise) return this.assetManifestPromise;
        this.assetManifestPromise = (async () => {
            if (!this.gltfLoader) return;
            try {
                const response = await fetch('/assets/3d/manifest.json', { cache: 'no-cache' });
                if (!response.ok) throw new Error(`manifest HTTP ${response.status}`);
                this.assetManifest = await response.json();
                // Do not preload every model. Demons are 5-7 MB each; pulling
                // all 18 (95 MB) up front made cold 3D starts unusable. The
                // player is loaded below; each demon loads on first spawn.
            } catch (error) {
                this.assetLoadFailures.set('manifest', error.message);
                console.warn('Low-poly 3D assets will use procedural fallbacks:', error);
            }
        })();
        return this.assetManifestPromise;
    }

    _ensureAuthoredAsset(assetKey) {
        if (!assetKey || !this.gltfLoader) return Promise.resolve(null);
        if (this.assetPrototypes.has(assetKey)) return Promise.resolve(this.assetPrototypes.get(assetKey));
        if (this.assetLoading.has(assetKey)) return this.assetLoading.get(assetKey);
        // A failed model must not be retried every frame while the demon is
        // close; keep the procedural fallback for this session.
        if (this.assetLoadFailures.has(assetKey)) return Promise.resolve(null);

        const load = this._loadAssetManifest().then(() => {
            const config = this.assetManifest && this.assetManifest.assets
                ? this.assetManifest.assets[assetKey]
                : null;
            if (!config || !config.source) return null;
            return this._loadAuthoredAsset(assetKey, config).catch(() => null);
        }).catch(() => null).finally(() => {
            this.assetLoading.delete(assetKey);
        });

        this.assetLoading.set(assetKey, load);
        return load;
    }

    _requestAuthoredAsset(assetKey) {
        // Fire and forget: the entity keeps its procedural fallback until
        // _syncEntityMap notices the prototype and swaps it in.
        this._ensureAuthoredAsset(assetKey);
    }

    _loadAuthoredAsset(assetKey, config) {
        const manifestUrl = new URL('/assets/3d/manifest.json', window.location.href);
        const sourceUrl = new URL(config.source, manifestUrl).href;
        return new Promise((resolve, reject) => {
            this.gltfLoader.load(sourceUrl, (gltf) => {
                gltf.scene.traverse((object) => {
                    if (!object.isMesh) return;
                    object.castShadow = false;
                    object.receiveShadow = false;
                    object.frustumCulled = true;
                });
                this.assetPrototypes.set(assetKey, {
                    scene: gltf.scene,
                    clips: gltf.animations || [],
                    config
                });
                this.assetLoadFailures.delete(assetKey);
                this.assetRevision++;
                resolve();
            }, undefined, (error) => {
                const message = error?.message || String(error);
                this.assetLoadFailures.set(assetKey, message);
                console.warn(`Unable to load ${assetKey}; using procedural fallback`, error);
                reject(error);
            });
        });
    }

    _createAuthoredEntity(assetKey) {
        const prototype = this.assetPrototypes.get(assetKey);
        if (!prototype) return null;
        const THREE = this.three;
        const wrapper = new THREE.Group();
        const model = window.cloneThreeSkeleton
            ? window.cloneThreeSkeleton(prototype.scene)
            : prototype.scene.clone(true);
        const config = prototype.config || {};
        model.rotation.y = Number(config.rotationY || 0);
        model.updateMatrixWorld(true);
        const bounds = new THREE.Box3().setFromObject(model);
        const size = bounds.getSize(new THREE.Vector3());
        const targetHeight = Number(config.height || 70);
        const authoredScale = Number(config.scale || 1);
        const scale = size.y > 0 ? (targetHeight / size.y) * authoredScale : authoredScale;
        model.scale.setScalar(scale);
        model.updateMatrixWorld(true);
        const scaledBounds = new THREE.Box3().setFromObject(model);
        model.position.y -= scaledBounds.min.y;
        wrapper.add(model);
        wrapper.userData.requestedAssetKey = assetKey;
        wrapper.userData.usingAuthoredAsset = true;
        wrapper.userData.assetRevision = this.assetRevision;

        if (prototype.clips.length) {
            const mixer = new THREE.AnimationMixer(model);
            const actions = new Map();
            for (const clip of prototype.clips) {
                const canonical = this._resolveClipRole(clip.name);
                if (!canonical || !(config.clips || []).includes(canonical) || actions.has(canonical)) continue;
                const action = mixer.clipAction(clip);
                if (canonical === 'death') action.clampWhenFinished = true;
                actions.set(canonical, action);
            }
            wrapper.userData.assetAnimation = { mixer, actions, current: null };
            this.animationMixers.add(mixer);
            this._setAnimation(wrapper, 'idle');
        }
        return wrapper;
    }

    _normalizeClipName(name) {
        return String(name || '').trim().toLowerCase().replace(/[ ._-]+/g, '');
    }

    /**
     * Map embedded clip names to the five game roles. Tripo returns both
     * "preset:slash" style names and unprefixed names ("slash", "hurt",
     * "fall") depending on the pipeline/version, so match known aliases rather
     * than requiring an exact string.
     */
    _resolveClipRole(name) {
        const normalized = this._normalizeClipName(name);
        if (!normalized) return null;
        if (normalized.includes('idle')) return 'idle';
        if (normalized.includes('walk')) return 'walk';
        if (normalized.includes('slash') || normalized.includes('attack') || normalized.includes('box')) return 'attack';
        if (normalized.includes('hurt') || normalized.includes('hit')) return 'hit';
        if (normalized.includes('death') || normalized.includes('fall') || normalized.includes('defeat')) return 'death';
        return null;
    }

    _setAnimation(group, name) {
        const state = group.userData.assetAnimation;
        if (!state || state.current === name) return;
        const next = state.actions.get(name) || state.actions.get(name === 'walk' ? 'idle' : 'walk') || state.actions.get('idle');
        if (!next) return;
        const previous = state.current ? state.actions.get(state.current) : null;
        if (previous && previous !== next) previous.fadeOut(0.12);
        next.reset();
        next.setLoop(name === 'idle' || name === 'walk' ? this.three.LoopRepeat : this.three.LoopOnce, name === 'idle' || name === 'walk' ? Infinity : 1);
        next.clampWhenFinished = name === 'death';
        next.fadeIn(0.12).play();
        state.current = name;
    }

    _disposeEntityObject(object) {
        const mixer = object?.userData?.assetAnimation?.mixer;
        if (mixer) {
            mixer.stopAllAction();
            this.animationMixers.delete(mixer);
        }
    }

    _installContextRecovery() {
        this.worldCanvas.addEventListener('webglcontextlost', (event) => {
            event.preventDefault();
            this.webglContextLost = true;
            this.contextRestorePending = false;
            this.contextLossCount++;
            this.lastContextEventAt = performance.now();
            this._recordContextEvent('lost', event.statusMessage || null);
            this.worldCanvas.style.visibility = 'hidden';
            this.recoveryCanvas.style.display = 'block';
            this._drawImmediateRecoveryFrame();
            console.warn(`Low-poly WebGL context lost; holding the latest ${this.viewMode} frame until restoration`);
        }, false);
        this.worldCanvas.addEventListener('webglcontextrestored', () => {
            this.webglContextLost = false;
            this.contextRestorePending = true;
            this.contextRestoreCount++;
            this.lastContextEventAt = performance.now();
            this._recordContextEvent('restored', null);
            this.cameraInitialized = false;
            this.worldCanvas.style.visibility = 'hidden';
            this.recoveryCanvas.style.display = 'block';
            console.info('Low-poly WebGL context restored; waiting for the first complete mesh frame');
        }, false);
    }

    _drawImmediateRecoveryFrame() {
        if (this.recoverySnapshotReady) return;
        const width = this.recoveryCanvas.width;
        const height = this.recoveryCanvas.height;
        const horizon = Math.round(height * 0.43);
        this.recoveryCtx.save();
        this.recoveryCtx.clearRect(0, 0, width, height);
        const sky = this.recoveryCtx.createLinearGradient(0, 0, 0, horizon);
        sky.addColorStop(0, '#80c8ed');
        sky.addColorStop(1, '#d5ecf5');
        this.recoveryCtx.fillStyle = sky;
        this.recoveryCtx.fillRect(0, 0, width, horizon);
        const ground = this.recoveryCtx.createLinearGradient(0, horizon, 0, height);
        ground.addColorStop(0, '#b9ad87');
        ground.addColorStop(1, '#756548');
        this.recoveryCtx.fillStyle = ground;
        this.recoveryCtx.fillRect(0, horizon, width, height - horizon);
        this.recoveryCtx.restore();
    }

    _captureRecoverySnapshot(now, player) {
        if (this.webglContextLost || this.recoverySnapshotCapturePending) return;
        const signature = this._getRecoverySnapshotSignature(player);

        // Guarantee one recovery image before play begins. Later refreshes use
        // ImageBitmap, but only after a changed player/level view settles.
        if (!this.recoverySnapshotReady) {
            try {
                this.recoveryCtx.drawImage(
                    this.worldCanvas,
                    0,
                    0,
                    this.recoveryCanvas.width,
                    this.recoveryCanvas.height
                );
                this.recoverySnapshotReady = true;
                this.recoverySnapshotCount++;
                this.lastRecoverySnapshotAt = now;
                this.recoverySnapshotSignature = signature;
                this.recoverySnapshotCandidate = null;
            } catch (error) {
                // Keep any previous valid recovery image.
            }
            return;
        }
        if (signature === this.recoverySnapshotSignature) {
            this.recoverySnapshotCandidate = null;
            return;
        }
        if (this.recoverySnapshotCandidate !== signature) {
            this.recoverySnapshotCandidate = signature;
            this.recoverySnapshotCandidateSince = now;
            return;
        }
        if (player?.isMoving || now - this.recoverySnapshotCandidateSince < this.recoverySnapshotSettleMs) return;
        if (typeof window.createImageBitmap !== 'function') return;

        this.recoverySnapshotCapturePending = true;
        window.createImageBitmap(this.worldCanvas).then((bitmap) => {
            if (!this.webglContextLost) {
                this.recoveryCtx.drawImage(
                    bitmap,
                    0,
                    0,
                    this.recoveryCanvas.width,
                    this.recoveryCanvas.height
                );
                this.recoverySnapshotReady = true;
                this.recoverySnapshotCount++;
                this.recoverySnapshotSignature = signature;
                this.recoverySnapshotCandidate = null;
                this.lastRecoverySnapshotAt = performance.now();
            }
            if (typeof bitmap.close === 'function') bitmap.close();
        }).catch(() => {
            // Keep the previous valid recovery image if an async copy fails.
        }).finally(() => {
            this.recoverySnapshotCapturePending = false;
        });
    }

    _getRecoverySnapshotSignature(player) {
        if (!player) return `${this.viewMode}:${this.cameraProfile}:no-player:${this.wallRevision}:${this.assetRevision}`;
        return [
            this.viewMode,
            this.cameraProfile,
            Math.round(player.x),
            Math.round(player.y),
            Number((player.viewAngle || 0).toFixed(3)),
            this.wallRevision,
            this.assetRevision
        ].join(':');
    }

    _detectGpuInfo() {
        const gl = this.webgl.getContext();
        const extension = gl.getExtension('WEBGL_debug_renderer_info');
        const vendor = extension
            ? gl.getParameter(extension.UNMASKED_VENDOR_WEBGL)
            : gl.getParameter(gl.VENDOR);
        const renderer = extension
            ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL)
            : gl.getParameter(gl.RENDERER);
        const label = String(renderer || 'Unknown GPU');
        return {
            vendor: String(vendor || 'Unknown vendor'),
            renderer: label,
            software: /swiftshader|llvmpipe|software|lavapipe/i.test(label)
        };
    }

    _recordContextEvent(type, statusMessage) {
        this.contextEventHistory.push({
            type,
            at: Math.round(performance.now()),
            statusMessage
        });
        if (this.contextEventHistory.length > 12) this.contextEventHistory.shift();
    }

    _drawRendererDiagnostics() {
        if (!this.diagnosticsEnabled) return;
        const recoveryActive = this._isRecoveryLayerActive();
        const state = this.webglContextLost ? 'LOST' : (this.contextRestorePending ? 'RESTORE FRAME' : 'LIVE');
        const gpuType = this.gpuInfo.software ? 'SOFTWARE GPU' : 'HARDWARE GPU';
        const lines = [
            `${this.viewMode} ${state} | ${gpuType}`,
            `loss ${this.contextLossCount}  restore ${this.contextRestoreCount}  snapshots ${this.recoverySnapshotCount}`,
            recoveryActive ? `cached ${this.viewMode} layer visible` : this.gpuInfo.renderer.slice(0, 42)
        ];
        const width = Math.min(292, Viewport.width - 12);
        const height = 47;
        const x = 6;
        const y = Math.max(48, Viewport.height - 150);
        this.ctx.save();
        this.ctx.fillStyle = 'rgba(0, 0, 0, 0.82)';
        this.ctx.fillRect(x, y, width, height);
        this.ctx.strokeStyle = this.webglContextLost ? '#ff6868' : '#67e8a5';
        this.ctx.lineWidth = 1;
        this.ctx.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);
        this.ctx.fillStyle = '#ffffff';
        this.ctx.font = '10px monospace';
        lines.forEach((line, index) => this.ctx.fillText(line, x + 6, y + 12 + index * 13));
        this.ctx.restore();
    }

    _completePendingContextRestore() {
        if (!this.contextRestorePending) return;
        this.contextRestorePending = false;
        this.worldCanvas.style.visibility = 'visible';
        this.recoveryCanvas.style.display = 'none';
        console.info('Low-poly WebGL first restored frame complete');
    }

    _isRecoveryLayerActive() {
        return this.webglContextLost || this.contextRestorePending;
    }

    _publishContextRecoveryState(gameState, player, monsters, healingPoints) {
        const previousStats = window.lowPoly3DStats || {};
        window.lowPoly3DStats = {
            ...previousStats,
            renderer: 'three-snapshot-recovery',
            viewMode: this.viewMode,
            cameraProfile: this.cameraProfile,
            gpu: this.gpuInfo,
            supportProbeCount: RendererThreeJS._supportProbeCount || 0,
            recoverySnapshots: this.recoverySnapshotCount,
            context: {
                lost: true,
                restorePending: this.contextRestorePending,
                losses: this.contextLossCount,
                restores: this.contextRestoreCount
            },
            contextEvents: this.contextEventHistory.slice(-6)
        };
        this.debugState = {
            mode: 'low-poly-3d',
            viewMode: this.viewMode,
            cameraProfile: this.cameraProfile,
            status: 'webgl-context-recovery',
            fallback: `last-${this.viewMode}-frame`,
            player: player ? {
                x: Math.round(player.x),
                y: Math.round(player.y),
                viewAngle: Number((player.viewAngle || 0).toFixed(3)),
                health: player.health,
                ammo: player.ammo
            } : null,
            monsters: (monsters || []).slice(0, 20).map((monster) => ({
                id: monster.id,
                type: monster.demonType || monster.monsterType,
                x: Math.round(monster.x),
                y: Math.round(monster.y),
                health: monster.health
            })),
            healingPoints: (healingPoints || []).length,
            monstersKilled: gameState?.monstersKilled,
            context: window.lowPoly3DStats.context
        };
    }

    _createEnvironment() {
        const THREE = this.three;
        const ambient = new THREE.AmbientLight(0xffffff, 1.15);
        this.scene.add(ambient);

        const hemisphere = new THREE.HemisphereLight(0xe8f8ff, 0x8a7652, 3.1);
        this.scene.add(hemisphere);

        const sun = new THREE.DirectionalLight(0xffe4b0, 3.2);
        sun.position.set(-350, 650, -250);
        this.scene.add(sun);

        const floorGeometry = new THREE.BoxGeometry(3000, 4, 3000);
        const floorMaterial = new THREE.MeshStandardMaterial({
            color: 0x8c805f,
            emissive: 0x201b10,
            emissiveIntensity: 0.22,
            roughness: 0.96,
            metalness: 0,
            flatShading: true
        });
        this.floor = new THREE.Mesh(floorGeometry, floorMaterial);
        this.floor.position.set(1500, -4, 1500);
        this.scene.add(this.floor);

        const grid = new THREE.GridHelper(3000, 60, 0xc5b98e, 0x6e654d);
        grid.position.set(1500, 0, 1500);
        grid.material.opacity = 0.16;
        grid.material.transparent = true;
        this.scene.add(grid);
        this.legacyGrid = grid;
    }

    _installVisibilityBridge() {
        window.setLowPolyWorldVisible = (visible) => {
            if (!visible) {
                this.worldCanvas.style.display = 'none';
                this.recoveryCanvas.style.display = 'none';
                return;
            }
            this.worldCanvas.style.display = 'block';
            this.worldCanvas.style.visibility = this._isRecoveryLayerActive() ? 'hidden' : 'visible';
            this.recoveryCanvas.style.display = this._isRecoveryLayerActive() ? 'block' : 'none';
        };
    }

    _syncCanvasLayers() {
        const rect = this.canvas.getBoundingClientRect();
        const width = Math.max(1, Viewport.width);
        const height = Math.max(1, Viewport.height);

        if (this.worldCanvas.width !== width || this.worldCanvas.height !== height) {
            this.webgl.setSize(width, height, false);
        }
        if (this.recoveryCanvas.width !== width || this.recoveryCanvas.height !== height) {
            this.recoveryCanvas.width = width;
            this.recoveryCanvas.height = height;
            this.recoverySnapshotReady = false;
            this.lastRecoverySnapshotAt = -Infinity;
        }
        this.camera3D.aspect = width / height;
        this.camera3D.updateProjectionMatrix();

        this.worldCanvas.style.display = 'block';
        this.worldCanvas.style.visibility = this._isRecoveryLayerActive() ? 'hidden' : 'visible';
        this.worldCanvas.style.left = '0';
        this.worldCanvas.style.top = '0';
        this.worldCanvas.style.width = `${rect.width}px`;
        this.worldCanvas.style.height = `${rect.height}px`;
        this.recoveryCanvas.style.display = this._isRecoveryLayerActive() ? 'block' : 'none';
        this.recoveryCanvas.style.left = '0';
        this.recoveryCanvas.style.top = '0';
        this.recoveryCanvas.style.width = `${rect.width}px`;
        this.recoveryCanvas.style.height = `${rect.height}px`;
        this.canvas.style.background = 'transparent';
    }

    _syncWorld(snapshot) {
        this._syncEnvironment(snapshot);
        this._syncPlayers(snapshot.gameState.players || {}, snapshot.player, snapshot.playerCode);
        this._syncMonsters(snapshot.monsters, snapshot.player);
        this._syncBullets(snapshot.gameState.bullets || []);
        this._syncHealing(snapshot.healingPoints);
        this._syncCollectibles(snapshot.gameState.collectibles || []);
        this._syncNpcs(snapshot.uiState.npcInteractions || []);
        this._updateCamera(snapshot.player, snapshot.monsters, snapshot.screenShake);
    }

    _resolveRequestedTheme(gameState) {
        if (['stone', 'earth', 'crystal', 'city'].includes(this.requestedThemeParam)) return this.requestedThemeParam;
        return (gameState && gameState.terrainTheme) || 'stone';
    }

    _resolveBiomeId(gameState) {
        const registry = window.BiomeRegistry;
        if (!registry) return null;
        if (this.requestedBiomeParam) return registry.resolve(this.requestedBiomeParam);
        // Keep the older ?theme= debug override working as a legacy path.
        if (this.requestedThemeParam) return null;
        const explicitBiome = gameState && (gameState.worldBiome || gameState.biome);
        if (explicitBiome) {
            const resolved = registry.resolve(explicitBiome);
            if (resolved) return resolved;
        }
        return registry.resolve(gameState && gameState.terrainTheme);
    }

    _setLegacyEnvironmentVisible(visible) {
        if (this.floor) this.floor.visible = visible;
        if (this.legacyGrid) this.legacyGrid.visible = visible;
    }

    _applyEnvironmentAtmosphere(plan) {
        const atmosphere = (plan && plan.atmosphere) || {};
        const background = atmosphere.background != null ? atmosphere.background : 0xb9ddca;
        const fog = atmosphere.fog != null ? atmosphere.fog : background;
        this.scene.background.setHex(background);
        this.scene.fog.color.setHex(fog);
        const firstPerson = this.cameraProfile === 'first-person';
        this.scene.fog.near = firstPerson
            ? (atmosphere.fogNearFirstPerson != null ? atmosphere.fogNearFirstPerson : 280)
            : (atmosphere.fogNear != null ? atmosphere.fogNear : 620);
        this.scene.fog.far = firstPerson
            ? (atmosphere.fogFarFirstPerson != null ? atmosphere.fogFarFirstPerson : 980)
            : (atmosphere.fogFar != null ? atmosphere.fogFar : 1450);
    }

    /**
     * The environment layer is an optional visual upgrade. When a biome kit
     * exists, it owns walls/ground/horizon; otherwise we keep the original
     * merged-instanced wall renderer as the explicit fallback.
     */
    _syncEnvironment(snapshot) {
        const gameState = snapshot.gameState || {};
        const walls = snapshot.walls || [];
        const biomeId = this._resolveBiomeId(gameState);
        const useEnvironment = !!(this.environmentLayer && biomeId && window.WorldComposer);

        if (!useEnvironment) {
            if (this.environmentPlan && this.environmentLayer) {
                this.environmentLayer.dispose();
                this.environmentPlan = null;
                this.environmentBiomeId = null;
                this.environmentWallsSource = null;
            }
            this._setLegacyEnvironmentVisible(true);
            const theme = this._resolveRequestedTheme(gameState);
            this._syncTheme(theme);
            this._syncWalls(walls, theme);
            return;
        }

        const needsBuild = !this.environmentPlan ||
            this.environmentBiomeId !== biomeId ||
            this.environmentWallsSource !== walls;
        if (needsBuild) {
            try {
                const constants = (typeof Constants !== 'undefined' && Constants) || window.Constants || {};
                const worldWidth = constants.WORLD_WIDTH || 3000;
                const worldHeight = constants.WORLD_HEIGHT || 3000;
                const hasSpawn = Number.isFinite(gameState.spawnX) && Number.isFinite(gameState.spawnY);
                const plan = window.WorldComposer.compose({
                    biomeId,
                    walls,
                    cellSize: constants.CELL_SIZE || 25,
                    world: { width: worldWidth, height: worldHeight },
                    focus: hasSpawn
                        ? { x: gameState.spawnX, y: gameState.spawnY }
                        : { x: worldWidth / 2, y: worldHeight / 2 },
                    seed: window.WorldComposer.deriveSeed({ biomeId, walls })
                });
                this.environmentLayer.sync(plan);
                this.environmentPlan = plan;
                this.environmentBiomeId = biomeId;
                this.environmentWallsSource = walls;
                this._clearLegacyWalls();
                this._setLegacyEnvironmentVisible(false);
                this._rebuildCameraWallGrid(walls);
            } catch (error) {
                console.warn('[3D] Environment layer failed; using legacy walls:', error);
                this.environmentLayer.dispose();
                this.environmentPlan = null;
                this.environmentBiomeId = null;
                this.environmentWallsSource = null;
                this._setLegacyEnvironmentVisible(true);
                const theme = this._resolveRequestedTheme(gameState);
                this._syncTheme(theme);
                this._syncWalls(walls, theme);
                return;
            }
        }
        this._applyEnvironmentAtmosphere(this.environmentPlan);
    }

    _syncTheme(theme) {
        const themes = {
            stone: { sky: 0x91cce8, fog: 0x91cce8, floor: 0x8c805f },
            earth: { sky: 0xe8bd82, fog: 0xd6a76d, floor: 0x72513b },
            crystal: { sky: 0xa8a2df, fog: 0x8179bf, floor: 0x544a75 },
            city: { sky: 0x9bc9dc, fog: 0x9bc9dc, floor: 0x687b68 }
        };
        const selected = themes[theme] || themes.stone;
        this.scene.background.setHex(selected.sky);
        this.scene.fog.color.setHex(selected.fog);
        this.scene.fog.near = this.cameraProfile === 'first-person' ? 300 : 620;
        this.scene.fog.far = this.cameraProfile === 'first-person' ? 980 : 1450;
        this.floor.material.color.setHex(selected.floor);
    }

    _clearLegacyWalls() {
        if (this.wallMesh) {
            this.scene.remove(this.wallMesh);
            this.wallMesh.geometry.dispose();
            this.wallMesh.material.dispose();
            this.wallMesh = null;
        }
        if (this.wallRoofMesh) {
            this.scene.remove(this.wallRoofMesh);
            this.wallRoofMesh.geometry.dispose();
            this.wallRoofMesh.material.dispose();
            this.wallRoofMesh = null;
        }
        for (const field of ['cityWindowMesh', 'cityDoorMesh']) {
            if (this[field]) {
                this.scene.remove(this[field]);
                this[field].geometry.dispose();
                this[field].material.dispose();
                this[field] = null;
            }
        }
        if (this.cityRoadMesh) {
            this.scene.remove(this.cityRoadMesh);
            this.cityRoadMesh.geometry.dispose();
            this.cityRoadMesh.material.dispose();
            this.cityRoadMesh = null;
        }
        for (const batch of this.cityFacadeBatches) {
            this.scene.remove(batch);
            batch.geometry.dispose();
            batch.material.dispose();
        }
        this.cityFacadeBatches = [];
        if (this.cityGableRoofMesh) {
            this.scene.remove(this.cityGableRoofMesh);
            this.cityGableRoofMesh.geometry.dispose();
            this.cityGableRoofMesh.material.dispose();
            this.cityGableRoofMesh = null;
        }
        if (this.cityGableEndMesh) {
            this.scene.remove(this.cityGableEndMesh);
            this.cityGableEndMesh.geometry.dispose();
            this.cityGableEndMesh.material.dispose();
            this.cityGableEndMesh = null;
        }
        this.wallSource = null;
        this.wallTheme = null;
    }

    _syncWalls(walls, theme) {
        if (walls === this.wallSource && theme === this.wallTheme) return;
        const THREE = this.three;
        this._clearLegacyWalls();
        this.wallSource = walls;
        this.wallTheme = theme;
        this.wallRevision++;
        this._rebuildCameraWallGrid(walls);
        if (!walls.length) return;

        const colors = {
            stone: 0x8e9bac,
            earth: 0x76543e,
            crystal: 0x6e5a94,
            city: 0xa9826f
        };
        const cityWallPalette = [0x4f9bd1, 0xe0b66d, 0xc85b52, 0x78b985, 0x62b4b0, 0xd3d0c4];
        const cityRoofPalette = [0x687783, 0x7c6f63, 0x78666a, 0x5d727b, 0x8a7968, 0x76677d];
        const emissiveColors = {
            stone: 0x3b434b,
            earth: 0x342318,
            crystal: 0x2c2240,
            city: 0x30343a
        };
        const mergedWalls = this._mergeWallRects(walls);
        // Group contiguous cells into building-sized visual footprints; the
        // original `walls` array remains authoritative for collision/occlusion.
        const visualWalls = theme === 'city'
            ? this._splitCityBuildingFootprints(mergedWalls)
            : mergedWalls;
        const geometry = new THREE.BoxGeometry(1, 1, 1);
        const material = new THREE.MeshStandardMaterial({
                color: 0xffffff,
                emissive: theme === 'city' ? 0xffffff : (emissiveColors[theme] || emissiveColors.stone),
                emissiveIntensity: theme === 'city' ? 0.08 : 0.65,
                roughness: 0.9,
                metalness: theme === 'crystal' ? 0.12 : 0,
                flatShading: true,
                vertexColors: true
            });
        const mesh = new THREE.InstancedMesh(geometry, material, visualWalls.length);
        const matrix = new THREE.Matrix4();
        const position = new THREE.Vector3();
        const quaternion = new THREE.Quaternion();
        const scale = new THREE.Vector3();
        const tint = new THREE.Color();
        const wallHeight = theme === 'city' ? 52 : 72;

        visualWalls.forEach((wall, index) => {
            const width = wall.width || 25;
            const depth = wall.height || 25;
            const style = wall.cityStyle || 0;
            const buildingHeight = theme === 'city' ? [42, 52, 62][style] : wallHeight;
            position.set(wall.x + width / 2, buildingHeight / 2, wall.y + depth / 2);
            scale.set(width, buildingHeight, depth);
            matrix.compose(position, quaternion, scale);
            mesh.setMatrixAt(index, matrix);

            const variation = (((wall.x * 13 + wall.y * 7 + index * 3) % 17) - 8) / 100;
            const cityColor = cityWallPalette[Math.abs(Math.floor(wall.x / 25) * 7 + Math.floor(wall.y / 25) * 11) % cityWallPalette.length];
            tint.setHex(theme === 'city' ? cityColor : (colors[theme] || colors.stone)).offsetHSL(0, 0, variation);
            mesh.setColorAt(index, tint);
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.frustumCulled = true;
        mesh.userData.sourceWallCount = walls.length;
        mesh.userData.mergedWallCount = visualWalls.length;
        this.wallMesh = mesh;
        this.scene.add(mesh);

        if (theme === 'city') {
            const roofGeometry = new THREE.BoxGeometry(1, 1, 1);
            const roofMaterial = new THREE.MeshStandardMaterial({
                color: 0x68727d,
                emissive: theme === 'city' ? 0xffffff : 0x000000,
                emissiveIntensity: theme === 'city' ? 0.06 : 0,
                roughness: 0.95,
                flatShading: true,
                vertexColors: true
            });
            const roofs = new THREE.InstancedMesh(roofGeometry, roofMaterial, visualWalls.length);
            visualWalls.forEach((wall, index) => {
                const width = wall.width || 25;
                const depth = wall.height || 25;
                const style = wall.cityStyle || 0;
                const buildingHeight = [42, 52, 62][style];
                position.set(wall.x + width / 2, buildingHeight + 3, wall.y + depth / 2);
                scale.set(width + (style === 1 ? 4 : 8), style === 2 ? 8 : (style === 1 ? 3 : 6), depth + 8);
                matrix.compose(position, quaternion, scale);
                roofs.setMatrixAt(index, matrix);
                const roofTint = (((wall.x * 5 + wall.y * 11 + index * 7) % 13) - 6) / 100;
                const roofColor = cityRoofPalette[Math.abs(Math.floor(wall.x / 25) * 5 + Math.floor(wall.y / 25) * 3) % cityRoofPalette.length];
                tint.setHex(roofColor).offsetHSL(0, 0, roofTint);
                roofs.setColorAt(index, tint);
            });
            roofs.instanceMatrix.needsUpdate = true;
            if (roofs.instanceColor) roofs.instanceColor.needsUpdate = true;
            roofs.frustumCulled = true;
            roofs.userData.sourceWallCount = walls.length;
            roofs.userData.mergedWallCount = visualWalls.length;
            this.wallRoofMesh = roofs;
            this.scene.add(roofs);

            const gableWalls = visualWalls.filter((wall) => (wall.cityStyle || 0) === 1);
            if (gableWalls.length) {
                const gableGeometry = new THREE.BoxGeometry(1, 1, 1);
                const gableMaterial = new THREE.MeshStandardMaterial({
                    color: 0x6f5d58,
                    emissive: 0xffffff,
                    emissiveIntensity: 0.06,
                    roughness: 0.9,
                    flatShading: true,
                    vertexColors: true
                });
                const gables = new THREE.InstancedMesh(gableGeometry, gableMaterial, gableWalls.length * 2);
                const roofQuaternion = new THREE.Quaternion();
                const roofAxis = new THREE.Vector3(0, 0, 1);
                gableWalls.forEach((wall, wallIndex) => {
                    const width = wall.width || 25;
                    const depth = wall.height || 25;
                    const buildingHeight = 52;
                    for (const side of [-1, 1]) {
                        position.set(wall.x + width / 2 + side * width * 0.18, buildingHeight + 10, wall.y + depth / 2);
                        scale.set(width * 0.55, 2.6, depth + 10);
                        roofQuaternion.setFromAxisAngle(roofAxis, side * -0.55);
                        matrix.compose(position, roofQuaternion, scale);
                        const meshIndex = wallIndex * 2 + (side === 1 ? 1 : 0);
                        gables.setMatrixAt(meshIndex, matrix);
                        tint.setHex(cityRoofPalette[(wallIndex + 2) % cityRoofPalette.length]);
                        gables.setColorAt(meshIndex, tint);
                    }
                });
                gables.instanceMatrix.needsUpdate = true;
                if (gables.instanceColor) gables.instanceColor.needsUpdate = true;
                gables.frustumCulled = true;
                this.cityGableRoofMesh = gables;
                this.scene.add(gables);

                const endGeometry = new THREE.BufferGeometry();
                endGeometry.setAttribute('position', new THREE.Float32BufferAttribute([
                    -1, 0, 0, 1, 0, 0, 0, 1, 0
                ], 3));
                endGeometry.computeVertexNormals();
                const endMaterial = new THREE.MeshStandardMaterial({
                    color: 0x8e746b,
                    emissive: 0xffffff,
                    emissiveIntensity: 0.05,
                    roughness: 0.9,
                    flatShading: true,
                    side: THREE.DoubleSide,
                    vertexColors: true
                });
                const ends = new THREE.InstancedMesh(endGeometry, endMaterial, gableWalls.length * 2);
                gableWalls.forEach((wall, wallIndex) => {
                    const width = wall.width || 25;
                    const depth = wall.height || 25;
                    const buildingHeight = 52;
                    for (const side of [-1, 1]) {
                        position.set(wall.x + width / 2, buildingHeight, wall.y + depth / 2 + side * (depth / 2 + 5));
                        scale.set(width / 2 + 4, 18, 1);
                        matrix.compose(position, quaternion, scale);
                        const endIndex = wallIndex * 2 + (side === 1 ? 1 : 0);
                        ends.setMatrixAt(endIndex, matrix);
                        tint.setHex(cityWallPalette[(wallIndex + 1) % cityWallPalette.length]);
                        ends.setColorAt(endIndex, tint);
                    }
                });
                ends.instanceMatrix.needsUpdate = true;
                if (ends.instanceColor) ends.instanceColor.needsUpdate = true;
                ends.frustumCulled = true;
                this.cityGableEndMesh = ends;
                this.scene.add(ends);
            }

            const windowGeometry = new THREE.BoxGeometry(1, 1, 1);
            const windowMaterial = new THREE.MeshStandardMaterial({
                color: 0xf4d88c,
                emissive: 0x6f4c1d,
                emissiveIntensity: 0.8,
                roughness: 0.5,
                flatShading: true,
                vertexColors: true
            });
            const doorMaterial = new THREE.MeshStandardMaterial({
                color: 0x4a2d23,
                roughness: 0.9,
                flatShading: true
            });
            const windows = new THREE.InstancedMesh(windowGeometry, windowMaterial, visualWalls.length * 2);
            const doors = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), doorMaterial, visualWalls.length);
            let windowIndex = 0;
            visualWalls.forEach((wall) => {
                const width = wall.width || 25;
                const depth = wall.height || 25;
                const windowWidth = Math.min(12, Math.max(6, width * 0.24));
                const windowHeight = 12;
                const style = wall.cityStyle || 0;
                const windowY = [28, 36, 44][style];
                for (const z of [wall.y - 0.8, wall.y + depth + 0.8]) {
                    position.set(wall.x + width / 2, windowY, z);
                    scale.set(windowWidth, windowHeight, 1.4);
                    matrix.compose(position, quaternion, scale);
                    windows.setMatrixAt(windowIndex, matrix);
                    tint.setHex(0xf4d88c).offsetHSL(0, 0, ((wall.x + wall.y + windowIndex) % 5) / 40 - 0.05);
                    windows.setColorAt(windowIndex, tint);
                    windowIndex += 1;
                }
                position.set(wall.x + width / 2, 19, wall.y - 1.1);
                scale.set(Math.min(14, Math.max(8, width * (style === 2 ? 0.34 : 0.28))), style === 0 ? 25 : 30, 1.8);
                matrix.compose(position, quaternion, scale);
                doors.setMatrixAt(visualWalls.indexOf(wall), matrix);
            });
            windows.instanceMatrix.needsUpdate = true;
            if (windows.instanceColor) windows.instanceColor.needsUpdate = true;
            windows.frustumCulled = true;
            doors.instanceMatrix.needsUpdate = true;
            doors.frustumCulled = true;
            this.cityWindowMesh = windows;
            this.cityDoorMesh = doors;
            this.scene.add(windows, doors);

            const facadeGeometry = new THREE.BoxGeometry(1, 1, 1);
            cityWallPalette.forEach((facadeColor, colorIndex) => {
                const matching = visualWalls.filter((wall) => {
                    return Math.abs(Math.floor(wall.x / 25) * 7 + Math.floor(wall.y / 25) * 11) % cityWallPalette.length === colorIndex;
                });
                if (!matching.length) return;
                const facadeMaterial = new THREE.MeshBasicMaterial({ color: facadeColor });
                const facadeBatch = new THREE.InstancedMesh(facadeGeometry, facadeMaterial, matching.length * 4);
                matching.forEach((wall, matchingIndex) => {
                    const width = wall.width || 25;
                    const depth = wall.height || 25;
                    const style = wall.cityStyle || 0;
                    const buildingHeight = [42, 52, 62][style];
                    const faces = [
                        [wall.x + width / 2, wall.y - 0.7, width, buildingHeight],
                        [wall.x + width / 2, wall.y + depth + 0.7, width, buildingHeight],
                        [wall.x - 0.7, wall.y + depth / 2, depth, buildingHeight],
                        [wall.x + width + 0.7, wall.y + depth / 2, depth, buildingHeight]
                    ];
                    faces.forEach((face, faceIndex) => {
                        const [x, z, span, height] = face;
                        position.set(x, height / 2, z);
                        scale.set(faceIndex < 2 ? span : 1.4, height - 4, faceIndex < 2 ? 1.4 : span);
                        matrix.compose(position, quaternion, scale);
                        facadeBatch.setMatrixAt(matchingIndex * 4 + faceIndex, matrix);
                    });
                });
                facadeBatch.instanceMatrix.needsUpdate = true;
                facadeBatch.frustumCulled = true;
                this.cityFacadeBatches.push(facadeBatch);
                this.scene.add(facadeBatch);
            });

            const roadGeometry = new THREE.BoxGeometry(1, 1, 1);
            const roadMaterial = new THREE.MeshBasicMaterial({ color: 0x4d5961 });
            const roads = new THREE.InstancedMesh(roadGeometry, roadMaterial, 16);
            const roadMatrix = new THREE.Matrix4();
            const roadPosition = new THREE.Vector3();
            const roadScale = new THREE.Vector3();
            for (let roadIndex = 0; roadIndex < 8; roadIndex += 1) {
                const center = 250 + roadIndex * 250;
                roadPosition.set(center, 0.5, 1000);
                roadScale.set(100, 1, 2000);
                roadMatrix.compose(roadPosition, quaternion, roadScale);
                roads.setMatrixAt(roadIndex * 2, roadMatrix);
                roadPosition.set(1000, 0.5, center);
                roadScale.set(2000, 1, 100);
                roadMatrix.compose(roadPosition, quaternion, roadScale);
                roads.setMatrixAt(roadIndex * 2 + 1, roadMatrix);
            }
            roads.instanceMatrix.needsUpdate = true;
            roads.frustumCulled = true;
            this.cityRoadMesh = roads;
            this.scene.add(roads);
        }
    }

    _rebuildCameraWallGrid(walls) {
        const cellSize = this.cameraWallCellSize;
        const cells = new Set();
        walls.forEach((wall) => {
            const minCol = Math.floor(wall.x / cellSize);
            const maxCol = Math.floor((wall.x + (wall.width || cellSize) - 0.01) / cellSize);
            const minRow = Math.floor(wall.y / cellSize);
            const maxRow = Math.floor((wall.y + (wall.height || cellSize) - 0.01) / cellSize);
            for (let row = minRow; row <= maxRow; row++) {
                for (let col = minCol; col <= maxCol; col++) cells.add(`${col}:${row}`);
            }
        });
        this.cameraWallCells = cells;
    }

    _splitCityBuildingFootprints(walls) {
        const maxWidth = 60;
        const footprints = [];
        walls.forEach((wall) => {
            const width = wall.width || 25;
            const depth = wall.height || 25;
            const columns = Math.max(1, Math.ceil(width / maxWidth));
            const segmentWidth = width / columns;
            for (let column = 0; column < columns; column += 1) {
                footprints.push({
                    x: wall.x + column * segmentWidth,
                    y: wall.y,
                    width: segmentWidth,
                    height: depth,
                    cityStyle: Math.abs(Math.floor(wall.x / 25) * 7 + Math.floor(wall.y / 25) * 11 + column * 13) % 3
                });
            }
        });
        return footprints;
    }

    _cameraPointBlocked(x, z) {
        const cellSize = this.cameraWallCellSize;
        const col = Math.floor(x / cellSize);
        const row = Math.floor(z / cellSize);
        return this.cameraWallCells.has(`${col}:${row}`);
    }

    _safeCameraDistance(player, forwardX, forwardZ, maximum) {
        let safe = 14;
        for (let distance = 22; distance <= maximum; distance += 8) {
            const x = player.x - forwardX * distance;
            const z = player.y - forwardZ * distance;
            if (this._cameraPointBlocked(x, z)) break;
            safe = distance;
        }
        return safe;
    }

    _mergeWallRects(walls) {
        const sorted = walls.map((wall) => ({
            x: wall.x,
            y: wall.y,
            width: wall.width || 25,
            height: wall.height || 25
        })).sort((a, b) => a.y - b.y || a.height - b.height || a.x - b.x);
        const merged = [];
        const epsilon = 0.01;

        sorted.forEach((wall) => {
            const previous = merged[merged.length - 1];
            const sameRow = previous
                && Math.abs(previous.y - wall.y) <= epsilon
                && Math.abs(previous.height - wall.height) <= epsilon;
            const touches = sameRow && Math.abs((previous.x + previous.width) - wall.x) <= epsilon;
            if (touches) previous.width += wall.width;
            else merged.push(wall);
        });
        return merged;
    }

    _syncPlayers(players, localPlayer, playerCode) {
        const list = Object.keys(players).map((code) => ({
            id: code,
            data: code === playerCode && localPlayer ? localPlayer : players[code]
        }));
        if (localPlayer && playerCode && !list.some((entry) => entry.id === playerCode)) {
            list.push({ id: playerCode, data: localPlayer });
        }
        this._syncEntityMap(this.entityMaps.players, list, (entry) => entry.id,
            () => this._createPlayerMesh(),
            (group, entry) => this._updatePlayerMesh(group, entry.data, entry.id === playerCode));
    }

    _syncMonsters(monsters, player) {
        this._syncEntityMap(this.entityMaps.monsters, monsters, (monster, index) => monster.id ?? `monster-${index}`,
            (monster) => this._createMonsterMesh(monster, player),
            (group, monster) => this._updateMonsterMesh(group, monster, player));
    }

    _syncBullets(bullets) {
        this._syncEntityMap(this.entityMaps.bullets, bullets, (bullet, index) => bullet.id ?? `bullet-${index}`,
            () => {
                const mesh = new this.three.Mesh(
                    this._geometry('bullet', () => new this.three.OctahedronGeometry(5, 0)),
                    this._material('bullet', () => new this.three.MeshBasicMaterial({ color: 0xffe06b }))
                );
                mesh.scale.set(0.65, 0.65, 1.8);
                return mesh;
            },
            (mesh, bullet) => {
                mesh.position.set(bullet.x, 28, bullet.y);
                if (typeof bullet.vx === 'number' && typeof bullet.vy === 'number') {
                    mesh.rotation.y = -Math.atan2(bullet.vy, bullet.vx) + Math.PI / 2;
                }
            });
    }

    setAimResult(result) {
        const type = result?.type === 'monster' ? 'hit' : (result?.type || 'miss');
        this.aimFeedback = {
            type,
            until: performance.now() + (type === 'hit' ? 1400 : 500),
            distance: Number.isFinite(result?.distance) ? Math.round(result.distance) : null,
            targetId: result?.monster?.id ?? null,
            targetType: result?.monster
                ? String(result.monster.demonType || result.monster.monsterType || 'Demon')
                : null,
            point: result?.point ? {
                x: Math.round(result.point.x),
                y: Math.round(result.point.y)
            } : null
        };
    }

    spawnShotTracer(player, target, shotResult = null) {
        if (!player || !target || this.webglContextLost) return false;

        const THREE = this.three;
        const facing = Number.isFinite(player.viewAngle)
            ? player.viewAngle
            : Math.atan2(target.y - player.y, target.x - player.x);
        const firstPerson = this.cameraProfile === 'first-person';
        const start = new THREE.Vector3(
            player.x + Math.cos(facing) * (firstPerson ? 16 : 22),
            firstPerson ? this.eyeHeight - 6 : 34,
            player.y + Math.sin(facing) * (firstPerson ? 16 : 22)
        );
        const end = new THREE.Vector3(
            target.x,
            shotResult?.type === 'monster' ? 38 : (firstPerson ? this.eyeHeight - 6 : 28),
            target.y
        );
        const direction = end.clone().sub(start);
        const distance = direction.length();
        if (distance < 1) return false;

        const group = new THREE.Group();
        const core = new THREE.Mesh(
            this._geometry('shot-tracer-core', () => new THREE.CylinderGeometry(4.2, 4.2, 34, 6, 1)),
            this._material('shot-tracer-core', () => new THREE.MeshBasicMaterial({
                color: 0xfff08a,
                depthTest: false,
                depthWrite: false
            }))
        );
        const glow = new THREE.Mesh(
            this._geometry('shot-tracer-glow', () => new THREE.CylinderGeometry(8, 8, 44, 6, 1)),
            this._material('shot-tracer-glow', () => new THREE.MeshBasicMaterial({
                color: 0xffa928,
                transparent: true,
                opacity: 0.4,
                depthTest: false,
                depthWrite: false,
                blending: THREE.AdditiveBlending
            }))
        );
        const tip = new THREE.Mesh(
            this._geometry('shot-tracer-tip', () => new THREE.OctahedronGeometry(7.5, 0)),
            this._material('shot-tracer-tip', () => new THREE.MeshBasicMaterial({
                color: 0xffffff,
                depthTest: false,
                depthWrite: false
            }))
        );
        tip.position.y = 20;
        group.add(glow, core, tip);
        group.traverse((object) => { object.renderOrder = 50; });
        group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
        group.position.copy(start);
        this.scene.add(group);

        const tracer = {
            group,
            start,
            end,
            startedAt: performance.now(),
            duration: Math.max(650, Math.min(850, distance / 0.6)),
            progress: 0,
            resultType: shotResult?.type || 'monster'
        };
        this.shotTracers.push(tracer);

        while (this.shotTracers.length > this.maxShotTracers) {
            const oldest = this.shotTracers.shift();
            this.scene.remove(oldest.group);
        }
        return true;
    }

    _updateShotTracers(now) {
        for (let index = this.shotTracers.length - 1; index >= 0; index--) {
            const tracer = this.shotTracers[index];
            const progress = Math.max(0, Math.min(1, (now - tracer.startedAt) / tracer.duration));
            tracer.progress = progress;
            tracer.group.position.lerpVectors(tracer.start, tracer.end, progress);
            const pulse = 0.92 + Math.sin(progress * Math.PI * 5) * 0.08;
            tracer.group.scale.setScalar(pulse);

            if (progress >= 1) {
                this.scene.remove(tracer.group);
                this.shotTracers.splice(index, 1);
            }
        }
    }

    _syncHealing(points) {
        this._syncEntityMap(this.entityMaps.healing, points, (point, index) => point.id ?? `heal-${index}`,
            () => this._createHealingMesh(),
            (group, point, index) => {
                group.position.set(point.x, 24 + Math.sin(this.elapsed * 2 + index) * 4, point.y);
                group.rotation.y = this.elapsed * 1.2;
            });
    }

    _syncCollectibles(items) {
        this._syncEntityMap(this.entityMaps.collectibles, items, (item, index) => item.id ?? item.storyObjectId ?? `${item.type}-${index}`,
            (item) => this._createCollectibleMesh(item.type),
            (group, item, index) => {
                group.position.set(item.x, 22 + Math.sin(this.elapsed * 1.8 + index) * 4, item.y);
                group.rotation.y = this.elapsed * 0.9 + index;
            });
    }

    _syncNpcs(interactions) {
        const visible = interactions.filter((entry) => entry && entry.position);
        this._syncEntityMap(this.entityMaps.npcs, visible, (entry, index) => entry.id ?? `npc-${index}`,
            () => this._createNpcMesh(),
            (group, entry) => group.position.set(entry.position.x, 0, entry.position.y));
    }

    _syncEntityMap(map, items, keyFor, create, update) {
        const live = new Set();
        items.forEach((item, index) => {
            const key = String(keyFor(item, index));
            live.add(key);
            let object = map.get(key);
            const requestedAssetKey = object?.userData?.requestedAssetKey;
            const canUpgrade = requestedAssetKey
                && !object.userData.usingAuthoredAsset
                && this.assetPrototypes.has(requestedAssetKey);
            if (canUpgrade) {
                this._disposeEntityObject(object);
                this.scene.remove(object);
                object = null;
            }
            if (!object) {
                object = create(item, index);
                object.userData.entityKey = key;
                map.set(key, object);
                this.scene.add(object);
            }
            update(object, item, index);
        });

        for (const [key, object] of map.entries()) {
            if (!live.has(key)) {
                this._disposeEntityObject(object);
                this.scene.remove(object);
                map.delete(key);
            }
        }
    }

    _createPlayerMesh() {
        const THREE = this.three;
        const authored = this._createAuthoredEntity('player.default');
        if (authored) {
            authored.add(this._createBlobShadow(22));
            return authored;
        }
        const group = new THREE.Group();
        const blue = this._material('player-blue', () => new THREE.MeshStandardMaterial({ color: 0x2878b8, roughness: 0.78, flatShading: true }));
        const skin = this._material('player-skin', () => new THREE.MeshStandardMaterial({ color: 0xd8a372, roughness: 0.9, flatShading: true }));
        const gold = this._material('player-gold', () => new THREE.MeshStandardMaterial({ color: 0xe2b13c, roughness: 0.55, metalness: 0.18, flatShading: true }));

        const torso = new THREE.Mesh(this._geometry('player-torso', () => new THREE.BoxGeometry(24, 30, 13)), blue);
        torso.position.y = 35;
        const head = new THREE.Mesh(this._geometry('player-head', () => new THREE.DodecahedronGeometry(10, 0)), skin);
        head.position.y = 58;
        group.add(torso, head);

        const fallbackLimbs = { arms: [], legs: [] };
        [-1, 1].forEach((side) => {
            const arm = new THREE.Mesh(this._geometry('player-limb', () => new THREE.BoxGeometry(7, 25, 7)), blue);
            arm.position.set(side * 16, 35, 0);
            arm.rotation.z = side * -0.16;
            const leg = new THREE.Mesh(this._geometry('player-leg', () => new THREE.BoxGeometry(8, 26, 9)), blue);
            leg.position.set(side * 7, 13, 0);
            fallbackLimbs.arms.push(arm);
            fallbackLimbs.legs.push(leg);
            group.add(arm, leg);
        });
        group.userData.fallbackLimbs = fallbackLimbs;

        const sword = new THREE.Mesh(this._geometry('player-sword', () => new THREE.BoxGeometry(3, 32, 3)), gold);
        sword.position.set(21, 31, -5);
        sword.rotation.z = -0.35;
        group.add(sword);

        const shadow = this._createBlobShadow(22);
        group.add(shadow);
        group.userData.requestedAssetKey = 'player.default';
        group.userData.usingAuthoredAsset = false;
        return group;
    }

    _updatePlayerMesh(group, player, isLocal) {
        if (!player) return;
        const lastPosition = group.userData.lastPlayerPosition;
        const moved = lastPosition
            ? Math.hypot(player.x - lastPosition.x, player.y - lastPosition.y)
            : 0;
        group.userData.lastPlayerPosition = { x: player.x, y: player.y };
        // Some flows update position without clearing isMoving (and vice versa),
        // so treat a real displacement as walking as well.
        const moving = !!player.isMoving || moved > 0.5;

        group.position.set(player.x, 0, player.y);
        let angle = typeof player.viewAngle === 'number'
            ? player.viewAngle
            : (player.facingDirection === 'left' ? Math.PI : 0);
        if (moved > 0.5 && lastPosition) {
            // Face the direction the body actually travelled. If a state sync
            // ever leaves viewAngle stale, the model still turns correctly.
            angle = Math.atan2(player.y - lastPosition.y, player.x - lastPosition.x);
        }
        group.rotation.y = -angle + Math.PI / 2;
        const stride = moving ? Math.sin(this.elapsed * 11) * 0.04 : 0;
        group.rotation.z = stride;
        group.visible = player.state !== 'disconnected'
            && !(isLocal && this.cameraProfile === 'first-person');
        group.scale.setScalar(isLocal ? 1.06 : 0.96);

        const fallback = group.userData.fallbackLimbs;
        if (fallback) {
            const swing = moving ? Math.sin(this.elapsed * 9) * 0.5 : 0;
            if (fallback.arms[0]) fallback.arms[0].rotation.x = -swing;
            if (fallback.arms[1]) fallback.arms[1].rotation.x = swing;
            if (fallback.legs[0]) fallback.legs[0].rotation.x = swing;
            if (fallback.legs[1]) fallback.legs[1].rotation.x = -swing;
        }

        const animation = player.health <= 0
            ? 'death'
            : (player.isAttacking ? 'attack' : (moving ? 'walk' : 'idle'));
        this._setAnimation(group, animation);
    }

    _createMonsterMesh(monster, player) {
        const THREE = this.three;
        const type = String(monster.demonType || monster.monsterType || 'Fear');
        const assetKey = `monster.${type.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        const authored = this._createAuthoredEntity(assetKey);
        if (authored) return this._decorateMonsterGroup(authored, assetKey, true);
        // Only fetch when the demon is close enough to matter. Distant demons
        // stay as cheap procedural silhouettes; the GLB is requested when they
        // approach (see _updateMonsterMesh) and swapped in place.
        const distance = player ? Math.hypot(monster.x - player.x, monster.y - player.y) : 0;
        if (!player || distance <= 460) this._requestAuthoredAsset(assetKey);
        const palette = this._monsterPalette(type);
        const bodyMaterial = this._material(`monster-body-${palette.key}`, () => new THREE.MeshStandardMaterial({
            color: palette.body,
            roughness: 0.82,
            metalness: 0.04,
            flatShading: true
        }));
        const accentMaterial = this._material(`monster-accent-${palette.key}`, () => new THREE.MeshStandardMaterial({
            color: palette.accent,
            roughness: 0.65,
            flatShading: true
        }));
        const eyeMaterial = this._material(`monster-eye-${palette.key}`, () => new THREE.MeshBasicMaterial({ color: palette.eye }));
        const group = new THREE.Group();

        const body = new THREE.Mesh(this._geometry('monster-body', () => new THREE.ConeGeometry(18, 42, 6, 1)), bodyMaterial);
        body.position.y = 25;
        const shoulders = new THREE.Mesh(this._geometry('monster-shoulders', () => new THREE.OctahedronGeometry(17, 0)), accentMaterial);
        shoulders.scale.set(1.35, 0.55, 0.72);
        shoulders.position.y = 39;
        const head = new THREE.Mesh(this._geometry('monster-head', () => new THREE.DodecahedronGeometry(12, 0)), bodyMaterial);
        head.position.y = 53;
        group.add(body, shoulders, head);

        [-1, 1].forEach((side) => {
            const horn = new THREE.Mesh(this._geometry('monster-horn', () => new THREE.ConeGeometry(4, 18, 5, 1)), accentMaterial);
            horn.position.set(side * 8, 67, 0);
            horn.rotation.z = side * -0.42;
            const eye = new THREE.Mesh(this._geometry('monster-eye', () => new THREE.OctahedronGeometry(2.2, 0)), eyeMaterial);
            eye.position.set(side * 4.5, 55, -10);
            group.add(horn, eye);
        });

        return this._decorateMonsterGroup(group, assetKey, false);
    }

    _decorateMonsterGroup(group, assetKey, usingAuthoredAsset) {
        const THREE = this.three;
        const aura = new THREE.Mesh(
            this._geometry('aura-ring', () => new THREE.RingGeometry(28, 31, 20)),
            this._material('freeze-aura', () => new THREE.MeshBasicMaterial({ color: 0x7ebcff, transparent: true, opacity: 0.34, side: THREE.DoubleSide }))
        );
        aura.rotation.x = -Math.PI / 2;
        aura.position.y = 1.2;
        aura.visible = false;
        aura.name = 'freezeAura';
        group.add(aura, this._createBlobShadow(23));

        const armor = new THREE.Mesh(
            this._geometry('armor-ring', () => new THREE.TorusGeometry(22, 2.2, 4, 12)),
            this._material('armor-gold', () => new THREE.MeshBasicMaterial({ color: 0xffd34f }))
        );
        armor.rotation.x = Math.PI / 2;
        armor.position.y = 35;
        armor.visible = false;
        armor.name = 'armorRing';
        group.add(armor);
        group.userData.requestedAssetKey = assetKey;
        group.userData.usingAuthoredAsset = usingAuthoredAsset;
        return group;
    }

    _updateMonsterMesh(group, monster, player) {
        if (player && group.userData
            && !group.userData.usingAuthoredAsset
            && group.userData.requestedAssetKey) {
            const distance = Math.hypot(monster.x - player.x, monster.y - player.y);
            if (distance <= 460) this._requestAuthoredAsset(group.userData.requestedAssetKey);
        }
        const bob = Math.sin(this.elapsed * 3.2 + this._hashString(String(monster.id || monster.demonType))) * 2.5;
        group.position.set(monster.x, bob, monster.y);
        if (player) group.rotation.y = Math.atan2(player.x - monster.x, player.y - monster.y);
        const baseScale = Math.max(0.8, (monster.width || 48) / 48);
        const dashScale = monster.isDashing ? 1.13 : 1;
        group.scale.set(baseScale * dashScale, baseScale, baseScale * dashScale);
        const aura = group.getObjectByName('freezeAura');
        const armor = group.getObjectByName('armorRing');
        if (aura) {
            aura.visible = !!monster.freezeAura;
            aura.rotation.z = this.elapsed * 0.55;
        }
        if (armor) {
            armor.visible = monster.armorHits > 0;
            armor.rotation.z = this.elapsed * 1.4;
        }
        group.visible = monster.health === undefined || monster.health > 0;
        const animation = monster.health <= 0
            ? 'death'
            : (monster.isDashing || monster.isAttacking
                ? 'attack'
                : (monster.hitFlash || monster.isHit ? 'hit' : (monster.freezeAura ? 'idle' : 'walk')));
        this._setAnimation(group, animation);
    }

    _createHealingMesh() {
        const THREE = this.three;
        const group = new THREE.Group();
        const material = this._material('healing', () => new THREE.MeshStandardMaterial({ color: 0x42e879, emissive: 0x0b6b32, emissiveIntensity: 0.9, flatShading: true }));
        const vertical = new THREE.Mesh(this._geometry('heal-v', () => new THREE.BoxGeometry(7, 31, 7)), material);
        const horizontal = new THREE.Mesh(this._geometry('heal-h', () => new THREE.BoxGeometry(25, 7, 7)), material);
        group.add(vertical, horizontal);
        return group;
    }

    _createCollectibleMesh(type) {
        const THREE = this.three;
        const colors = { sword: 0xffd54f, belt: 0xd9a52e, helmet: 0xc7d1dc, breastplate: 0xb87842, sandals: 0x7fd7f1, shield: 0xf1c84d, smoothStone: 0xc9b18b };
        const material = new THREE.MeshStandardMaterial({ color: colors[type] || 0xf1c84d, roughness: 0.52, metalness: 0.22, flatShading: true });
        let geometry;
        if (type === 'smoothStone') geometry = new THREE.DodecahedronGeometry(11, 0);
        else if (type === 'sword') geometry = new THREE.BoxGeometry(5, 34, 5);
        else geometry = new THREE.OctahedronGeometry(14, 0);
        return new THREE.Mesh(geometry, material);
    }

    _createNpcMesh() {
        const THREE = this.three;
        const group = new THREE.Group();
        const robe = this._material('npc-robe', () => new THREE.MeshStandardMaterial({ color: 0x4da9d6, roughness: 0.9, flatShading: true }));
        const skin = this._material('npc-skin', () => new THREE.MeshStandardMaterial({ color: 0xd7a77b, roughness: 0.9, flatShading: true }));
        const body = new THREE.Mesh(this._geometry('npc-body', () => new THREE.ConeGeometry(17, 45, 6)), robe);
        body.position.y = 23;
        const head = new THREE.Mesh(this._geometry('npc-head', () => new THREE.DodecahedronGeometry(10, 0)), skin);
        head.position.y = 53;
        group.add(body, head, this._createBlobShadow(20));
        return group;
    }

    _createBlobShadow(radius) {
        const THREE = this.three;
        const shadow = new THREE.Mesh(
            this._geometry(`shadow-${radius}`, () => new THREE.CircleGeometry(radius, 16)),
            this._material('blob-shadow', () => new THREE.MeshBasicMaterial({ color: 0x161b22, transparent: true, opacity: 0.23, depthWrite: false }))
        );
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.y = 0.4;
        return shadow;
    }

    _updateCamera(player, monsters, screenShake) {
        if (!player) return;
        const THREE = this.three;
        const angle = typeof player.viewAngle === 'number'
            ? player.viewAngle
            : (player.facingDirection === 'left' ? Math.PI : 0);
        const forwardX = Math.cos(angle);
        const forwardZ = Math.sin(angle);
        if (this.cameraProfile === 'first-person') {
            const shakeX = screenShake && screenShake.duration > 0 ? screenShake.x * 0.14 : 0;
            const shakeY = screenShake && screenShake.duration > 0 ? screenShake.y * 0.1 : 0;
            const desired = new THREE.Vector3(
                player.x + shakeX,
                this.eyeHeight + shakeY,
                player.y
            );
            const target = new THREE.Vector3(
                player.x + forwardX * 240 + shakeX,
                this.eyeHeight + shakeY,
                player.y + forwardZ * 240
            );
            this.camera3D.position.copy(desired);
            this.cameraTarget.copy(target);
            this.camera3D.lookAt(target);
            this.cameraInitialized = true;
            this.lastCameraPlayerPosition = new THREE.Vector2(player.x, player.y);
            this.cameraFraming = { nearestMonsterId: null, nearestMonsterDistance: null };
            return;
        }
        const cameraDistance = 280;
        const cameraHeight = 380;
        const shakeX = screenShake && screenShake.duration > 0 ? screenShake.x * 0.7 : 0;
        const shakeY = screenShake && screenShake.duration > 0 ? screenShake.y * 0.45 : 0;
        const desired = new THREE.Vector3(
            player.x - forwardX * cameraDistance + shakeX,
            cameraHeight + shakeY,
            player.y - forwardZ * cameraDistance
        );
        const target = new THREE.Vector3(
            player.x + forwardX * 180,
            24,
            player.y + forwardZ * 180
        );
        const nearestMonster = (monsters || [])
            .filter((monster) => monster && (monster.health === undefined || monster.health > 0))
            .map((monster) => {
                const dx = monster.x - player.x;
                const dz = monster.y - player.y;
                const distance = Math.hypot(dx, dz);
                const forwardDot = distance > 0 ? (dx * forwardX + dz * forwardZ) / distance : 1;
                return { monster, distance, forwardDot };
            })
            .filter((entry) => entry.distance <= 700 && entry.forwardDot > -0.15)
            .sort((a, b) => a.distance - b.distance)[0];
        if (nearestMonster) {
            const focusWeight = 0.22;
            target.x += (nearestMonster.monster.x - target.x) * focusWeight;
            target.z += (nearestMonster.monster.y - target.z) * focusWeight;
            this.cameraFraming = {
                nearestMonsterId: nearestMonster.monster.id ?? null,
                nearestMonsterDistance: Math.round(nearestMonster.distance)
            };
        } else {
            this.cameraFraming = { nearestMonsterId: null, nearestMonsterDistance: null };
        }
        const currentPlayerPosition = new THREE.Vector2(player.x, player.y);
        const spawnCorrection = this.lastCameraPlayerPosition
            && this.lastCameraPlayerPosition.distanceToSquared(currentPlayerPosition) > 40000;
        if (!this.cameraInitialized || spawnCorrection) {
            this.camera3D.position.copy(desired);
            this.cameraInitialized = true;
        } else {
            this.camera3D.position.lerp(desired, 0.2);
        }
        this.lastCameraPlayerPosition = currentPlayerPosition;
        this.cameraTarget.copy(target);
        this.camera3D.lookAt(target);
    }

    _drawInterface(gameState, player, monsters, camera, uiState, inventoryState, mouseX, mouseY) {
        this.drawTopBar(uiState);
        this.drawHUD(player, gameState, uiState);
        this.drawMissionTaskCard(uiState);
        const onboardingState = this.cameraProfile === 'first-person' && uiState.onboardingGuide?.target === 'move'
            ? {
                ...uiState,
                onboardingGuide: {
                    ...uiState.onboardingGuide,
                    text: 'Turn, listen, and move carefully toward the demon.',
                    worldX: null,
                    worldY: null
                }
            }
            : uiState;
        this.drawOnboardingGuide(onboardingState, player, camera);
        this.drawInventoryHUD(inventoryState || { inventory: {}, activeBuffs: {}, inventoryOpen: false });
        this.drawVerseTestButton();
        this.drawMessages(uiState);
        this.drawFrozenIndicator(uiState.movementFrozen);
        this._drawControlsOverlay();
        this._drawFirstPersonCrosshair();

        if (uiState.currentVerse) {
            this.displayBibleVerse(uiState.currentVerse.text, uiState.currentVerse.reference, uiState.quiz);
        }
        this.drawFlashMessages(uiState.flashMessages);
        if (uiState.menuState && uiState.menuState.menuOpen) this.drawMenuPanel(uiState.menuState);
        if (uiState.goalsOverlayVisible) this.drawGoalsPanel(uiState);
        this.drawCategoryPicker(uiState);
        if (uiState.speedPromptVisible && !uiState.storyPause && !uiState.goalsOverlayVisible) this.drawSpeedPrompt();
        if (uiState.storyPause && uiState.storyPause.type === 'questHub') this.drawQuestHubOverlay(uiState.storyPause);
        else this.drawStoryPauseOverlay(uiState.storyPause);
        this._drawFirstPersonTargetLabel(monsters, player);
    }

    _drawFirstPersonCrosshair() {
        if (this.cameraProfile !== 'first-person') return;
        const active = performance.now() <= this.aimFeedback.until;
        const type = active ? this.aimFeedback.type : 'neutral';
        const color = type === 'hit' ? '#ffe46b' : (type === 'wall' ? '#ff9b6b' : (type === 'miss' ? '#d4e6f4' : '#ffffff'));
        const centerX = Viewport.width / 2;
        const centerY = Viewport.height / 2;
        const gap = type === 'hit' ? 4 : 6;
        const arm = type === 'hit' ? 9 : 7;

        this.ctx.save();
        this.ctx.strokeStyle = 'rgba(0, 0, 0, 0.72)';
        this.ctx.lineWidth = 4;
        this._strokeCrosshair(centerX, centerY, gap, arm);
        this.ctx.strokeStyle = color;
        this.ctx.lineWidth = 2;
        this._strokeCrosshair(centerX, centerY, gap, arm);
        this.ctx.restore();
    }

    _drawFirstPersonTargetLabel(monsters, player) {
        if (this.cameraProfile !== 'first-person' || !player) return;
        const resolveAim = window.resolveFirstPersonAim;
        if (typeof resolveAim !== 'function') return;
        const result = resolveAim(monsters || [], player);
        const feedbackActive = performance.now() <= this.aimFeedback.until;
        const feedbackTarget = feedbackActive && this.aimFeedback.targetId
            ? (monsters || []).find((monster) => monster?.id === this.aimFeedback.targetId)
            : null;
        const feedbackLabelTarget = feedbackActive && this.aimFeedback.targetType
            ? { demonType: this.aimFeedback.targetType, health: null, maxHealth: null }
            : null;
        const target = result?.type === 'monster' ? result.monster : (feedbackTarget || feedbackLabelTarget);
        if (!target || (Number.isFinite(target.health) && target.health <= 0)) return;

        const type = String(target.demonType || target.monsterType || 'Demon');
        const health = Number.isFinite(target.health) ? Math.max(0, target.health) : null;
        const maxHealth = Number.isFinite(target.maxHealth) && target.maxHealth > 0
            ? target.maxHealth
            : health;
        const label = health === null ? `DEMON: ${type}` : `DEMON: ${type}  ${health}/${maxHealth}`;
        const centerX = Viewport.width / 2;
        const centerY = Viewport.height / 2;
        this.ctx.save();
        this.ctx.font = 'bold 15px Arial, sans-serif';
        this.ctx.textAlign = 'center';
        this.ctx.textBaseline = 'middle';
        const textWidth = this.ctx.measureText(label).width;
        const boxWidth = Math.min(Viewport.width - 24, textWidth + 26);
        const boxHeight = 30;
        const boxX = centerX - boxWidth / 2;
        const boxY = centerY + 26;
        this.ctx.fillStyle = 'rgba(8, 16, 27, 0.86)';
        this.ctx.strokeStyle = 'rgba(255, 228, 107, 0.92)';
        this.ctx.lineWidth = 2;
        this.ctx.beginPath();
        this.ctx.roundRect(boxX, boxY, boxWidth, boxHeight, 7);
        this.ctx.fill();
        this.ctx.stroke();
        this.ctx.fillStyle = '#ffe46b';
        this.ctx.fillText(label, centerX, boxY + boxHeight / 2);
        this.ctx.restore();
    }

    _strokeCrosshair(x, y, gap, arm) {
        this.ctx.beginPath();
        this.ctx.moveTo(x - gap - arm, y);
        this.ctx.lineTo(x - gap, y);
        this.ctx.moveTo(x + gap, y);
        this.ctx.lineTo(x + gap + arm, y);
        this.ctx.moveTo(x, y - gap - arm);
        this.ctx.lineTo(x, y - gap);
        this.ctx.moveTo(x, y + gap);
        this.ctx.lineTo(x, y + gap + arm);
        this.ctx.stroke();
    }

    _monsterPalette(type) {
        const known = {
            fear: { body: 0x3f315e, accent: 0x8057a6, eye: 0xffdf6b },
            doubt: { body: 0x31536a, accent: 0x4e8ca0, eye: 0xbff8ff },
            condemnation: { body: 0x672f35, accent: 0x9d4a3b, eye: 0xffbc66 },
            pride: { body: 0x6d5427, accent: 0xd09b39, eye: 0xffed8a },
            anger: { body: 0x762d24, accent: 0xd34b2f, eye: 0xfff0a0 },
            deception: { body: 0x245847, accent: 0x4e9d72, eye: 0xb6ffbd }
        };
        const key = type.toLowerCase();
        if (known[key]) return { key, ...known[key] };
        const hue = (this._hashString(key) % 360) / 360;
        const body = new this.three.Color().setHSL(hue, 0.34, 0.31).getHex();
        const accent = new this.three.Color().setHSL(hue, 0.48, 0.52).getHex();
        return { key, body, accent, eye: 0xffe98c };
    }

    _geometry(key, factory) {
        if (!this.geometries.has(key)) this.geometries.set(key, factory());
        return this.geometries.get(key);
    }

    _material(key, factory) {
        if (!this.materials.has(key)) this.materials.set(key, factory());
        return this.materials.get(key);
    }

    _hashString(value) {
        let hash = 2166136261;
        for (let i = 0; i < value.length; i++) {
            hash ^= value.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
        return Math.abs(hash >>> 0);
    }

    _publishStats() {
        const info = this.webgl.info.render;
        window.lowPoly3DStats = {
            renderer: 'three',
            viewMode: this.viewMode,
            cameraProfile: this.cameraProfile,
            revision: this.three.REVISION,
            calls: info.calls,
            triangles: info.triangles,
            points: info.points,
            lines: info.lines,
            walls: this.wallMesh ? {
                source: this.wallMesh.userData.sourceWallCount,
                merged: this.wallMesh.userData.mergedWallCount
            } : { source: 0, merged: 0 },
            environment: this.environmentLayer ? this.environmentLayer.getStats() : null,
            entities: {
                players: this.entityMaps.players.size,
                monsters: this.entityMaps.monsters.size,
                bullets: this.entityMaps.bullets.size,
                shotTracers: this.shotTracers.length,
                healing: this.entityMaps.healing.size,
                collectibles: this.entityMaps.collectibles.size,
                npcs: this.entityMaps.npcs.size
            },
            assets: {
                authoredLoaded: Array.from(this.assetPrototypes.keys()),
                fallbacksActive: Array.from(this.assetManifest?.assets ? Object.entries(this.assetManifest.assets)
                    .filter(([, config]) => !config.source)
                    .map(([key]) => key) : []),
                failures: Object.fromEntries(this.assetLoadFailures)
            },
            gpu: this.gpuInfo,
            supportProbeCount: RendererThreeJS._supportProbeCount || 0,
            recoverySnapshots: this.recoverySnapshotCount,
            context: {
                lost: this.webglContextLost,
                restorePending: this.contextRestorePending,
                losses: this.contextLossCount,
                restores: this.contextRestoreCount
            },
            contextEvents: this.contextEventHistory.slice(-6)
        };
    }

    _publishDebugState(gameState, player, monsters, healingPoints) {
        const projectedPlayer = player && this.cameraProfile !== 'first-person'
            ? new this.three.Vector3(player.x, 30, player.y).project(this.camera3D)
            : null;
        this.debugState = {
            mode: 'low-poly-3d',
            viewMode: this.viewMode,
            coordinates: 'top-down game coordinates: +x right/east, +y down/south; rendered as +x and +z',
            player: player ? {
                x: Math.round(player.x),
                y: Math.round(player.y),
                viewAngle: Number((player.viewAngle || 0).toFixed(3)),
                health: player.health,
                ammo: player.ammo,
                moving: !!player.isMoving
            } : null,
            camera: {
                profile: this.cameraProfile,
                x: Math.round(this.camera3D.position.x),
                y: Math.round(this.camera3D.position.y),
                z: Math.round(this.camera3D.position.z),
                fov: this.camera3D.fov,
                target: {
                    x: Math.round(this.cameraTarget.x),
                    y: Math.round(this.cameraTarget.y),
                    z: Math.round(this.cameraTarget.z)
                },
                framing: this.cameraFraming,
                eyeHeight: this.cameraProfile === 'first-person' ? this.eyeHeight : null,
                localPlayerVisible: this.cameraProfile !== 'first-person',
                projectedPlayer: projectedPlayer ? {
                    x: Number(projectedPlayer.x.toFixed(3)),
                    y: Number(projectedPlayer.y.toFixed(3)),
                    z: Number(projectedPlayer.z.toFixed(3))
                } : null
            },
            context: {
                lost: this.webglContextLost,
                restorePending: this.contextRestorePending,
                losses: this.contextLossCount,
                restores: this.contextRestoreCount
            },
            monsters: (monsters || []).slice(0, 20).map((monster) => {
                const projected = new this.three.Vector3(monster.x, 35, monster.y).project(this.camera3D);
                return {
                    id: monster.id,
                    type: monster.demonType || monster.monsterType,
                    x: Math.round(monster.x),
                    y: Math.round(monster.y),
                    health: monster.health,
                    boss: !!monster.isBoss,
                    projected: {
                        x: Number(projected.x.toFixed(3)),
                        y: Number(projected.y.toFixed(3)),
                        onScreen: Math.abs(projected.x) <= 1 && Math.abs(projected.y) <= 1 && projected.z >= -1 && projected.z <= 1
                    }
                };
            }),
            healingPoints: (healingPoints || []).length,
            bullets: (gameState.bullets || []).length,
            shotTracers: this.shotTracers.map((tracer) => ({
                x: Math.round(tracer.group.position.x),
                y: Math.round(tracer.group.position.z),
                progress: Number(tracer.progress.toFixed(2)),
                resultType: tracer.resultType
            })),
            aim: this.aimFeedback,
            monstersKilled: gameState.monstersKilled,
            monstersToKill: gameState.monstersToKill,
            performance: window.lowPoly3DStats
        };
    }
}

window.RendererThreeJS = RendererThreeJS;
