/**
 * WorldComposer — pure, deterministic environment planner.
 *
 * Input:  authoritative wall data + a biome + a seed.
 * Output: a WorldPlan describing barrier runs, landmark anchors, ground,
 *         horizon and atmosphere. No Three.js or DOM is used here, so the
 *         maze/barrier contract can be tested in plain Node.
 *
 * The composer may only derive visual data from existing wall cells. It never
 * adds, removes or moves gameplay collision, and landmark allocations must sit
 * on blocked cells.
 */
(function () {
    let WallRects, BiomeRegistry;
    if (typeof module !== 'undefined' && module.exports) {
        WallRects = require('../WallRects');
        BiomeRegistry = require('./BiomeRegistry');
    } else {
        WallRects = window.WallRects;
        BiomeRegistry = window.BiomeRegistry;
    }

    const VERSION = 1;
    const MIN_BARRIER_HEIGHT = 64;
    const EPSILON = 0.01;

    function hashString(value) {
        let hash = 2166136261 >>> 0;
        const text = String(value == null ? '' : value);
        for (let i = 0; i < text.length; i++) {
            hash ^= text.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
        return hash >>> 0;
    }

    function hashInt(hash, value) {
        let v = Number(value) | 0;
        for (let byte = 0; byte < 4; byte++) {
            hash ^= (v >>> (byte * 8)) & 0xff;
            hash = Math.imul(hash, 16777619);
        }
        return hash >>> 0;
    }

    function wallRect(wall) {
        return {
            x: Number(wall.x) || 0,
            y: Number(wall.y) || 0,
            width: Number(wall.width != null ? wall.width : wall.w) || 0,
            height: Number(wall.height != null ? wall.height : wall.h) || 0
        };
    }

    /** Stable checksum of the wall set; used for reproducible visual variation. */
    function hashWalls(walls) {
        let hash = 2166136261 >>> 0;
        if (!Array.isArray(walls)) return hash;
        hash = hashInt(hash, walls.length);
        for (let i = 0; i < walls.length; i++) {
            const wall = walls[i];
            if (!wall) continue;
            const rect = wallRect(wall);
            hash = hashInt(hash, Math.round(rect.x));
            hash = hashInt(hash, Math.round(rect.y));
            hash = hashInt(hash, Math.round(rect.width));
            hash = hashInt(hash, Math.round(rect.height));
        }
        return hash >>> 0;
    }

    /**
     * Derive a per-mission visual seed. All clients can compute this from the
     * server-provided mission data and wall list, so multiplayer rooms agree on
     * landmarks and barrier variants.
     */
    function deriveSeed(options) {
        const opts = options || {};
        let hash = hashString([
            opts.biomeId || 'unknown-biome',
            VERSION,
            opts.missionId || '',
            opts.extra || ''
        ].join(':'));
        hash = hashInt(hash, hashWalls(opts.walls || []));
        return hash >>> 0;
    }

    function makeRng(seed) {
        let state = (seed >>> 0) || 0x9e3779b9;
        return function () {
            state = (state + 0x6d2b79f5) >>> 0;
            let t = state;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function normalizeWalls(walls, cellSize) {
        if (!WallRects) throw new Error('WorldComposer: WallRects is unavailable');
        const input = Array.isArray(walls) ? walls : [];
        const normalized = WallRects.build(input, cellSize);
        return {
            rects: normalized.rects.map((rect) => ({
                x: rect.x,
                y: rect.y,
                w: rect.w,
                h: rect.h,
                irregular: !!rect.irregular
            })),
            inputCount: input.length
        };
    }

    function forEachCoveredCell(rect, cellSize, cols, rows, callback) {
        if (!rect || !(rect.w > 0) || !(rect.h > 0)) return;
        const minCol = Math.max(0, Math.floor((rect.x + EPSILON) / cellSize));
        const maxCol = Math.min(cols - 1, Math.floor((rect.x + rect.w - EPSILON) / cellSize));
        const minRow = Math.max(0, Math.floor((rect.y + EPSILON) / cellSize));
        const maxRow = Math.min(rows - 1, Math.floor((rect.y + rect.h - EPSILON) / cellSize));
        for (let row = minRow; row <= maxRow; row++) {
            for (let col = minCol; col <= maxCol; col++) {
                callback(col, row);
            }
        }
    }

    function buildBlockedGrid(rects, cellSize, cols, rows) {
        const grid = new Uint8Array(cols * rows);
        rects.forEach((rect) => {
            forEachCoveredCell(rect, cellSize, cols, rows, (col, row) => {
                grid[row * cols + col] = 1;
            });
        });
        return grid;
    }

    function pickWeighted(definitions, rng) {
        const list = Array.isArray(definitions) ? definitions.filter((entry) => entry && entry.id) : [];
        if (!list.length) return null;
        let total = 0;
        for (let i = 0; i < list.length; i++) {
            total += Math.max(0, Number(list[i].weight) || 1);
        }
        let roll = rng() * total;
        for (let i = 0; i < list.length; i++) {
            roll -= Math.max(0, Number(list[i].weight) || 1);
            if (roll <= 0) return list[i].id;
        }
        return list[list.length - 1].id;
    }

    function pickHeight(biome, familyId, kind, rng) {
        const family = biome.barrierHeights && biome.barrierHeights[familyId];
        const range = (family && family[kind]) || [82, 96];
        const low = Math.max(MIN_BARRIER_HEIGHT, Number(range[0]) || MIN_BARRIER_HEIGHT);
        const high = Math.max(low, Number(range[1]) || low);
        const height = low + rng() * (high - low);
        return Math.round(height / 2) * 2;
    }

    function classifyBarrier(rect, cellSize) {
        return Math.min(rect.w, rect.h) >= cellSize * 3 - EPSILON ? 'block' : 'thin';
    }

    function buildBarrierRuns(rects, biome, cellSize, rng) {
        const runs = [];
        for (let i = 0; i < rects.length; i++) {
            const rect = rects[i];
            const kind = classifyBarrier(rect, cellSize);
            const familyPool = biome.barrierFamilies && biome.barrierFamilies[kind];
            const family = pickWeighted(familyPool, rng) || pickWeighted(biome.barrierFamilies && biome.barrierFamilies.thin, rng) || 'mossy-masonry';
            runs.push({
                x: rect.x,
                y: rect.y,
                w: rect.w,
                h: rect.h,
                kind,
                family,
                height: pickHeight(biome, family, kind, rng),
                seed: Math.floor(rng() * 0xffffffff) >>> 0,
                irregular: !!rect.irregular
            });
        }
        return runs;
    }

    /**
     * Pick landmark anchors from existing solid wall runs. A landmark support is
     * one full blocked grid cell inside a wall run; the authored landmark base
     * must stay inside that cell. Canopies and other upper geometry may extend
     * beyond it, but only above the barrier mass.
     */
    function allocateLandmarks(options) {
        const { runs, grid, cols, rows, cellSize, worldWidth, worldHeight, biome, focus, rng } = options;
        const config = biome.landmark;
        if (!config) return [];

        const preferredDistance = Array.isArray(config.preferredDistance) ? config.preferredDistance : [220, 1100];
        const minDistance = Math.max(0, Number(preferredDistance[0]) || 0);
        const maxDistance = Math.max(minDistance, Number(preferredDistance[1]) || minDistance);
        const preferredCenter = Number(config.preferredDistanceCenter) || (minDistance + maxDistance) / 2;
        const spacing = Math.max(0, Number(config.spacing) || 320);
        const minCount = Math.max(0, Number(config.minCount) || 0);
        const maxCount = Math.max(minCount, Number(config.maxCount) || minCount);

        const candidates = [];
        for (let runIndex = 0; runIndex < runs.length; runIndex++) {
            const run = runs[runIndex];
            if (run.w < cellSize - EPSILON || run.h < cellSize - EPSILON) continue;

            const col = Math.max(0, Math.min(cols - 1, Math.floor((run.x + run.w / 2) / cellSize)));
            const row = Math.max(0, Math.min(rows - 1, Math.floor((run.y + run.h / 2) / cellSize)));
            const supportX = col * cellSize;
            const supportY = row * cellSize;

            // The support cell must fit completely inside the run.
            if (supportX < run.x - EPSILON || supportY < run.y - EPSILON ||
                supportX + cellSize > run.x + run.w + EPSILON ||
                supportY + cellSize > run.y + run.h + EPSILON) {
                continue;
            }
            if (!grid[row * cols + col]) continue;

            const x = supportX + cellSize / 2;
            const y = supportY + cellSize / 2;
            const distance = Math.hypot(x - focus.x, y - focus.y);
            const areaCells = (run.w / cellSize) * (run.h / cellSize);
            const nearEdge = x < cellSize * 3 || y < cellSize * 3 ||
                x > worldWidth - cellSize * 3 || y > worldHeight - cellSize * 3;

            let score = Math.abs(distance - preferredCenter) / 100;
            if (nearEdge) score += 2.5;
            score -= Math.min(4, Math.log2(areaCells + 1)) * 0.35;

            candidates.push({
                runIndex,
                run,
                support: { x: supportX, y: supportY, w: cellSize, h: cellSize },
                x,
                y,
                distance,
                areaCells,
                score
            });
        }

        if (!candidates.length) return [];

        candidates.sort((a, b) => (a.score - b.score) ||
            (b.areaCells - a.areaCells) ||
            (a.runIndex - b.runIndex));

        const target = Math.min(candidates.length, minCount + Math.floor(rng() * (maxCount - minCount + 1)));
        const inBand = candidates.filter((candidate) => candidate.distance >= minDistance && candidate.distance <= maxDistance);
        const farEnough = candidates.filter((candidate) => candidate.distance >= minDistance);
        const pools = [inBand, farEnough, candidates];

        const chosen = [];
        for (let p = 0; p < pools.length && chosen.length < target; p++) {
            const pool = pools[p];
            for (let i = 0; i < pool.length && chosen.length < target; i++) {
                const candidate = pool[i];
                if (chosen.some((picked) => Math.hypot(picked.x - candidate.x, picked.y - candidate.y) < spacing)) {
                    continue;
                }
                chosen.push(candidate);
            }
        }
        if (chosen.length < minCount) {
            for (let i = 0; i < candidates.length && chosen.length < minCount; i++) {
                const candidate = candidates[i];
                if (chosen.some((picked) => picked.support.x === candidate.support.x && picked.support.y === candidate.support.y)) {
                    continue;
                }
                chosen.push(candidate);
            }
        }

        return chosen.map((candidate) => ({
            kind: config.id,
            x: candidate.x,
            y: candidate.y,
            support: candidate.support,
            baseHeight: candidate.run.height,
            seed: Math.floor(rng() * 0xffffffff) >>> 0
        }));
    }

    function normalizeSeed(seed, fallback) {
        if (typeof seed === 'number' && Number.isFinite(seed)) return seed >>> 0;
        if (typeof seed === 'string' && seed.length) return hashString(seed);
        return fallback >>> 0;
    }

    /**
     * Compose a WorldPlan from authoritative walls and a biome.
     * Throws for an unknown biome; renderer/fallback code decides how to handle
     * that (this module never substitutes another biome's look silently).
     */
    function compose(options) {
        const opts = options || {};
        const biome = opts.biome || (BiomeRegistry && opts.biomeId ? BiomeRegistry.get(opts.biomeId) : null);
        if (!biome) throw new Error('WorldComposer.compose: unknown biome "' + (opts.biomeId || '') + '"');
        if (!WallRects) throw new Error('WorldComposer.compose: WallRects is unavailable');

        const cellSize = Number(opts.cellSize) > 0 ? Number(opts.cellSize) : 25;
        const requestedWidth = Number(opts.world && opts.world.width) || Number(opts.worldWidth) || 3000;
        const requestedHeight = Number(opts.world && opts.world.height) || Number(opts.worldHeight) || 3000;
        const worldWidth = Math.max(cellSize, Math.round(requestedWidth));
        const worldHeight = Math.max(cellSize, Math.round(requestedHeight));
        const cols = Math.ceil(worldWidth / cellSize);
        const rows = Math.ceil(worldHeight / cellSize);
        const walls = Array.isArray(opts.walls) ? opts.walls : [];
        const wallHash = hashWalls(walls);
        const seed = normalizeSeed(opts.seed, deriveSeed({ biomeId: biome.id, walls }));

        const normalized = normalizeWalls(walls, cellSize);
        const rects = normalized.rects;
        const grid = buildBlockedGrid(rects, cellSize, cols, rows);
        const rng = makeRng(hashString(biome.id + ':' + biome.version + ':' + seed + ':' + wallHash));

        const barrierRuns = buildBarrierRuns(rects, biome, cellSize, rng);
        const focus = opts.focus && Number.isFinite(opts.focus.x) && Number.isFinite(opts.focus.y)
            ? { x: opts.focus.x, y: opts.focus.y }
            : { x: worldWidth / 2, y: worldHeight / 2 };
        const landmarks = allocateLandmarks({
            runs: barrierRuns,
            grid,
            cols,
            rows,
            cellSize,
            worldWidth,
            worldHeight,
            biome,
            focus,
            rng
        });

        let blockedCells = 0;
        for (let i = 0; i < grid.length; i++) blockedCells += grid[i];
        const familyCounts = {};
        barrierRuns.forEach((run) => {
            familyCounts[run.family] = (familyCounts[run.family] || 0) + 1;
        });

        const focusKey = Math.round(focus.x * 100) + ':' + Math.round(focus.y * 100);
        return {
            version: VERSION,
            key: biome.id + ':' + biome.version + ':' + seed.toString(16) + ':' + wallHash.toString(16) + ':' + focusKey,
            biomeId: biome.id,
            biomeLabel: biome.label,
            biomeVersion: biome.version,
            seed,
            wallHash,
            focus,
            world: { width: worldWidth, height: worldHeight, cellSize, cols, rows },
            barrierRuns,
            landmarks,
            groundId: biome.groundId,
            horizonId: biome.horizonId,
            ambientId: biome.ambientId,
            atmosphere: Object.assign({}, biome.atmosphere || {}),
            stats: {
                sourceWalls: walls.length,
                mergedRects: rects.length,
                blockedCells,
                barrierRuns: barrierRuns.length,
                landmarkCount: landmarks.length,
                familyCounts
            }
        };
    }

    /**
     * Test-only / runtime invariant check for the visual-to-collision contract.
     * Because barriers are generated from the same rects, a failure here means
     * a future edit (or a malformed plan) broke the barrier honesty rules.
     */
    function validate(plan, options) {
        const opts = options || {};
        const errors = [];
        const add = (message) => {
            errors.push(message);
        };

        if (!plan || typeof plan !== 'object') {
            return { ok: false, errors: ['plan is missing'], errorCount: 1 };
        }
        const cellSize = Number(plan.world && plan.world.cellSize) || Number(opts.cellSize) || 25;
        const width = Number(plan.world && plan.world.width) || Number(opts.world && opts.world.width) || 3000;
        const height = Number(plan.world && plan.world.height) || Number(opts.world && opts.world.height) || 3000;
        const cols = Math.ceil(width / cellSize);
        const rows = Math.ceil(height / cellSize);
        const walls = Array.isArray(opts.walls) ? opts.walls : [];
        const blocked = new Uint8Array(cols * rows);
        const covered = new Uint8Array(cols * rows);

        walls.forEach((wall) => {
            const rect = wallRect(wall);
            forEachCoveredCell({ x: rect.x, y: rect.y, w: rect.width, h: rect.height }, cellSize, cols, rows, (col, row) => {
                blocked[row * cols + col] = 1;
            });
        });

        const runs = Array.isArray(plan.barrierRuns) ? plan.barrierRuns : [];
        runs.forEach((run, index) => {
            if (!(run.w > 0) || !(run.h > 0)) {
                add('barrier run ' + index + ' has no footprint');
                return;
            }
            if (!(run.height >= MIN_BARRIER_HEIGHT)) {
                add('barrier run ' + index + ' is shorter than ' + MIN_BARRIER_HEIGHT + ' units');
            }
            forEachCoveredCell(run, cellSize, cols, rows, (col, row) => {
                const cellIndex = row * cols + col;
                covered[cellIndex] = 1;
                if (!blocked[cellIndex]) {
                    add('barrier run ' + index + ' covers walkable cell ' + col + ',' + row);
                }
            });
        });

        let missing = 0;
        for (let row = 0; row < rows; row++) {
            for (let col = 0; col < cols; col++) {
                const cellIndex = row * cols + col;
                if (blocked[cellIndex] && !covered[cellIndex]) {
                    missing++;
                    if (missing <= 10) add('blocked cell ' + col + ',' + row + ' has no visual barrier');
                }
            }
        }
        if (missing > 10) add((missing - 10) + ' additional blocked cells have no visual barrier');

        const landmarks = Array.isArray(plan.landmarks) ? plan.landmarks : [];
        landmarks.forEach((landmark, index) => {
            const support = landmark && landmark.support;
            if (!support || !(support.w > 0) || !(support.h > 0)) {
                add('landmark ' + index + ' has no support footprint');
                return;
            }
            if (!(Number(landmark.baseHeight) >= MIN_BARRIER_HEIGHT)) {
                add('landmark ' + index + ' base is shorter than ' + MIN_BARRIER_HEIGHT + ' units');
            }
            forEachCoveredCell(support, cellSize, cols, rows, (col, row) => {
                if (!blocked[row * cols + col]) {
                    add('landmark ' + index + ' support covers walkable cell ' + col + ',' + row);
                }
            });
        });

        return {
            ok: errors.length === 0,
            errors: errors.slice(0, 25),
            errorCount: errors.length
        };
    }

    const WorldComposer = {
        VERSION,
        MIN_BARRIER_HEIGHT,
        compose,
        validate,
        deriveSeed,
        hashWalls,
        hashString,
        normalizeWalls
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = WorldComposer;
    } else {
        window.WorldComposer = WorldComposer;
    }
})();
