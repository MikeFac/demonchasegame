'use strict';

/**
 * Ad-hoc Node tests for the pure 3D environment composition layer.
 * Run with: node test/world-composer-test.js
 */

const assert = require('assert');
const MapGeneratorFactory = require('../src/shared/map-generators');
const BiomeRegistry = require('../src/client/worlds/BiomeRegistry');
const WorldComposer = require('../src/client/worlds/WorldComposer');

let passed = 0;
let failed = 0;

function test(name, fn) {
    try {
        fn();
        passed++;
        console.log('  ok  ' + name);
    } catch (error) {
        failed++;
        console.error('FAIL  ' + name);
        console.error('      ' + (error && error.stack ? error.stack.split('\n').slice(0, 3).join('\n      ') : error));
    }
}

function generate(style) {
    const originalLog = console.log;
    console.log = () => {};
    try {
        return MapGeneratorFactory.generateMap(style, 3000, 3000, 25);
    } finally {
        console.log = originalLog;
    }
}

function composeFor(style, extra) {
    const map = generate(style);
    const options = Object.assign({
        biomeId: 'verdant-ruins',
        walls: map.walls,
        cellSize: 25,
        world: { width: 3000, height: 3000 }
    }, extra || {});
    const plan = WorldComposer.compose(options);
    return { map, plan, options };
}

console.log('BiomeRegistry');

test('maps forest, earth, crystal and stone themes to their kits and leaves kitless themes to legacy fallback', () => {
    assert.strictEqual(BiomeRegistry.resolve('forest'), 'verdant-ruins');
    assert.strictEqual(BiomeRegistry.resolve(' Verdant Ruins '), 'verdant-ruins');
    assert.strictEqual(BiomeRegistry.resolve('earth'), 'sunstone-canyon');
    assert.strictEqual(BiomeRegistry.resolve('desert'), 'sunstone-canyon');
    assert.strictEqual(BiomeRegistry.resolve(' Sunstone Canyon '), 'sunstone-canyon');
    assert.strictEqual(BiomeRegistry.resolve('crystal'), 'frostspire');
    assert.strictEqual(BiomeRegistry.resolve('ice'), 'frostspire');
    assert.strictEqual(BiomeRegistry.resolve(' Frostspire '), 'frostspire');
    assert.strictEqual(BiomeRegistry.resolve('stone'), 'highland-meadows');
    assert.strictEqual(BiomeRegistry.resolve('highlands'), 'highland-meadows');
    assert.strictEqual(BiomeRegistry.resolve('green-hills'), 'highland-meadows');
    assert.strictEqual(BiomeRegistry.resolve('city'), 'city-grid');
    assert.strictEqual(BiomeRegistry.resolve('urban'), 'city-grid');
    assert.strictEqual(BiomeRegistry.get('forest').id, 'verdant-ruins');
    assert.strictEqual(BiomeRegistry.get('earth').id, 'sunstone-canyon');
    assert.strictEqual(BiomeRegistry.get('crystal').id, 'frostspire');
    assert.strictEqual(BiomeRegistry.get('stone').id, 'highland-meadows');
    assert.strictEqual(BiomeRegistry.get('unknown'), null);
});

console.log('WorldComposer');

test('composes a valid plan for every generated map style', () => {
    const styles = MapGeneratorFactory.AVAILABLE_STYLES;
    assert.ok(styles.length >= 6, 'expected the six map styles');
    styles.forEach((style) => {
        const { map, plan } = composeFor(style);
        const validation = WorldComposer.validate(plan, { walls: map.walls, cellSize: 25 });
        assert.strictEqual(validation.ok, true, style + ': ' + JSON.stringify(validation.errors));
        assert.ok(plan.barrierRuns.length > 0, style + ' has no barrier runs');
        assert.ok(plan.landmarks.length >= 2 && plan.landmarks.length <= 3,
            style + ' landmark count ' + plan.landmarks.length);
        assert.strictEqual(plan.biomeId, 'verdant-ruins');
        assert.strictEqual(plan.stats.mergedRects, plan.barrierRuns.length);
        plan.barrierRuns.forEach((run) => {
            assert.ok(run.height >= WorldComposer.MIN_BARRIER_HEIGHT, style + ' short barrier');
        });
    });
});

test('composes a valid Sunstone Canyon plan for every generated map style', () => {
    const styles = MapGeneratorFactory.AVAILABLE_STYLES;
    styles.forEach((style) => {
        const { map, plan } = composeFor(style, { biomeId: 'sunstone-canyon' });
        const validation = WorldComposer.validate(plan, { walls: map.walls, cellSize: 25 });
        assert.strictEqual(validation.ok, true, style + ': ' + JSON.stringify(validation.errors));
        assert.ok(plan.barrierRuns.length > 0, style + ' has no Sunstone barrier runs');
        assert.ok(plan.landmarks.length >= 2 && plan.landmarks.length <= 3,
            style + ' landmark count ' + plan.landmarks.length);
        assert.strictEqual(plan.biomeId, 'sunstone-canyon');
        plan.landmarks.forEach((landmark) => assert.strictEqual(landmark.kind, 'sun-arch'));
        plan.barrierRuns.forEach((run) => {
            assert.ok(['sandstone-cliff', 'sunbrick-ruin'].includes(run.family),
                style + ' used unexpected Sunstone family ' + run.family);
            assert.ok(run.height >= WorldComposer.MIN_BARRIER_HEIGHT, style + ' short Sunstone barrier');
        });
        assert.ok(plan.stats.familyCounts['sandstone-cliff'] > 0, style + ' has no sandstone cliffs');
    });
});

test('composes a valid Frostspire plan for every generated map style', () => {
    const styles = MapGeneratorFactory.AVAILABLE_STYLES;
    styles.forEach((style) => {
        const { map, plan } = composeFor(style, { biomeId: 'frostspire' });
        const validation = WorldComposer.validate(plan, { walls: map.walls, cellSize: 25 });
        assert.strictEqual(validation.ok, true, style + ': ' + JSON.stringify(validation.errors));
        assert.ok(plan.barrierRuns.length > 0, style + ' has no Frostspire barrier runs');
        assert.ok(plan.landmarks.length >= 2 && plan.landmarks.length <= 3,
            style + ' landmark count ' + plan.landmarks.length);
        assert.strictEqual(plan.biomeId, 'frostspire');
        plan.landmarks.forEach((landmark) => assert.strictEqual(landmark.kind, 'frost-spire'));
        plan.barrierRuns.forEach((run) => {
            assert.ok(['frosted-masonry', 'ice-crystal'].includes(run.family),
                style + ' used unexpected Frostspire family ' + run.family);
            assert.ok(run.height >= WorldComposer.MIN_BARRIER_HEIGHT, style + ' short Frostspire barrier');
        });
        assert.ok(plan.stats.familyCounts['frosted-masonry'] > 0, style + ' has no frosted masonry');
        assert.ok(plan.stats.familyCounts['ice-crystal'] > 0, style + ' has no ice crystals');
    });
});

test('composes a valid Highland Meadows plan for every generated map style', () => {
    const styles = MapGeneratorFactory.AVAILABLE_STYLES;
    styles.forEach((style) => {
        const { map, plan } = composeFor(style, { biomeId: 'highland-meadows' });
        const validation = WorldComposer.validate(plan, { walls: map.walls, cellSize: 25 });
        assert.strictEqual(validation.ok, true, style + ': ' + JSON.stringify(validation.errors));
        assert.ok(plan.barrierRuns.length > 0, style + ' has no Highland barrier runs');
        assert.ok(plan.landmarks.length >= 2 && plan.landmarks.length <= 3,
            style + ' landmark count ' + plan.landmarks.length);
        assert.strictEqual(plan.biomeId, 'highland-meadows');
        plan.landmarks.forEach((landmark) => assert.strictEqual(landmark.kind, 'stone-circle'));
        plan.barrierRuns.forEach((run) => {
            assert.ok(['grassy-hill', 'limestone-cliff'].includes(run.family),
                style + ' used unexpected Highland family ' + run.family);
            assert.ok(run.height >= WorldComposer.MIN_BARRIER_HEIGHT, style + ' short Highland barrier');
        });
        assert.ok(plan.stats.familyCounts['grassy-hill'] > 0, style + ' has no grassy hills');
        assert.ok(plan.stats.familyCounts['limestone-cliff'] > 0, style + ' has no limestone cliffs');
    });
});

test('composes a valid City Grid plan for every generated map style', () => {
    const styles = MapGeneratorFactory.AVAILABLE_STYLES;
    styles.forEach((style) => {
        const { map, plan } = composeFor(style, { biomeId: 'city-grid' });
        const validation = WorldComposer.validate(plan, { walls: map.walls, cellSize: 25 });
        assert.strictEqual(validation.ok, true, style + ': ' + JSON.stringify(validation.errors));
        assert.ok(plan.barrierRuns.length > 0, style + ' has no City barrier runs');
        assert.ok(plan.landmarks.length >= 2 && plan.landmarks.length <= 3,
            style + ' landmark count ' + plan.landmarks.length);
        assert.strictEqual(plan.biomeId, 'city-grid');
        plan.landmarks.forEach((landmark) => assert.strictEqual(landmark.kind, 'city-plaza'));
        plan.barrierRuns.forEach((run) => {
            assert.ok(['city-brick', 'city-glass'].includes(run.family),
                style + ' used unexpected City family ' + run.family);
            assert.ok(run.height >= WorldComposer.MIN_BARRIER_HEIGHT, style + ' short City barrier');
        });
        const cityFamilies = (plan.stats.familyCounts['city-brick'] || 0) +
            (plan.stats.familyCounts['city-glass'] || 0);
        assert.ok(cityFamilies > 0, style + ' has no city building families');
    });
});

test('is deterministic, uses no Math.random, and two clients get identical plans', () => {
    const map = generate('classic');
    const options = {
        biomeId: 'verdant-ruins',
        walls: map.walls,
        cellSize: 25,
        world: { width: 3000, height: 3000 }
    };
    const originalRandom = Math.random;
    Math.random = () => {
        throw new Error('WorldComposer must not call Math.random');
    };
    let first;
    let second;
    try {
        first = WorldComposer.compose(options);
        second = WorldComposer.compose(options);
    } finally {
        Math.random = originalRandom;
    }
    assert.strictEqual(JSON.stringify(first), JSON.stringify(second));
    assert.strictEqual(first.key, second.key);
    assert.strictEqual(first.seed, second.seed);
    assert.strictEqual(first.wallHash, WorldComposer.hashWalls(map.walls));
});

test('different wall layouts under the same biome produce different seeds and keys', () => {
    const a = composeFor('classic').plan;
    const b = composeFor('open').plan;
    assert.notStrictEqual(a.seed, b.seed);
    assert.notStrictEqual(a.key, b.key);
    assert.notStrictEqual(a.wallHash, b.wallHash);
});

test('landmark supports sit on blocked cells, one cell each, and never repeat a cell', () => {
    const { map, plan } = composeFor('labyrinth');
    const cellSize = 25;
    const cols = 120;
    const blocked = new Uint8Array(cols * 120);
    map.walls.forEach((wall) => {
        const minCol = Math.floor(wall.x / cellSize);
        const maxCol = Math.floor((wall.x + wall.width - 0.01) / cellSize);
        const minRow = Math.floor(wall.y / cellSize);
        const maxRow = Math.floor((wall.y + wall.height - 0.01) / cellSize);
        for (let row = minRow; row <= maxRow; row++) {
            for (let col = minCol; col <= maxCol; col++) blocked[row * cols + col] = 1;
        }
    });
    const uses = new Set();
    plan.landmarks.forEach((landmark) => {
        assert.strictEqual(landmark.kind, 'great-tree');
        assert.strictEqual(landmark.support.w, cellSize);
        assert.strictEqual(landmark.support.h, cellSize);
        assert.ok(landmark.baseHeight >= WorldComposer.MIN_BARRIER_HEIGHT);
        const col = landmark.support.x / cellSize;
        const row = landmark.support.y / cellSize;
        assert.strictEqual(blocked[row * cols + col], 1, 'landmark support cell is not blocked');
        const cellKey = col + ':' + row;
        assert.ok(!uses.has(cellKey), 'two landmarks share a support cell');
        uses.add(cellKey);
    });
});

test('validate rejects missing barriers, walkable barriers, short barriers and bad landmark supports', () => {
    const { map, plan } = composeFor('open');
    const options = { walls: map.walls, cellSize: 25 };
    assert.strictEqual(WorldComposer.validate(plan, options).ok, true);

    const noBarriers = JSON.parse(JSON.stringify(plan));
    noBarriers.barrierRuns = [];
    const noBarrierResult = WorldComposer.validate(noBarriers, options);
    assert.strictEqual(noBarrierResult.ok, false);
    assert.ok(noBarrierResult.errors.some((message) => /no visual barrier/.test(message)));

    const shortBarrier = JSON.parse(JSON.stringify(plan));
    shortBarrier.barrierRuns[0].height = 40;
    const shortResult = WorldComposer.validate(shortBarrier, options);
    assert.strictEqual(shortResult.ok, false);
    assert.ok(shortResult.errors.some((message) => /shorter than 64/.test(message)));

    // Find a walkable 25x25 cell in the plan's grid.
    const cellSize = 25;
    const cols = plan.world.cols;
    const rows = plan.world.rows;
    const blocked = new Uint8Array(cols * rows);
    map.walls.forEach((wall) => {
        const minCol = Math.floor(wall.x / cellSize);
        const maxCol = Math.floor((wall.x + wall.width - 0.01) / cellSize);
        const minRow = Math.floor(wall.y / cellSize);
        const maxRow = Math.floor((wall.y + wall.height - 0.01) / cellSize);
        for (let row = minRow; row <= maxRow; row++) {
            for (let col = minCol; col <= maxCol; col++) blocked[row * cols + col] = 1;
        }
    });
    let freeCell = null;
    for (let row = 0; row < rows && !freeCell; row++) {
        for (let col = 0; col < cols; col++) {
            if (!blocked[row * cols + col]) {
                freeCell = { col, row };
                break;
            }
        }
    }
    assert.ok(freeCell, 'open map should have a walkable cell');
    const falseBarrier = JSON.parse(JSON.stringify(plan));
    falseBarrier.barrierRuns.push({
        x: freeCell.col * cellSize,
        y: freeCell.row * cellSize,
        w: cellSize,
        h: cellSize,
        kind: 'thin',
        family: 'mossy-masonry',
        height: 80,
        seed: 1
    });
    const falseBarrierResult = WorldComposer.validate(falseBarrier, options);
    assert.strictEqual(falseBarrierResult.ok, false);
    assert.ok(falseBarrierResult.errors.some((message) => /covers walkable cell/.test(message)));

    const badLandmark = JSON.parse(JSON.stringify(plan));
    if (!badLandmark.landmarks.length) {
        badLandmark.landmarks.push({
            kind: 'great-tree',
            x: freeCell.col * cellSize + cellSize / 2,
            y: freeCell.row * cellSize + cellSize / 2,
            support: { x: freeCell.col * cellSize, y: freeCell.row * cellSize, w: cellSize, h: cellSize },
            baseHeight: 80,
            seed: 1
        });
    } else {
        badLandmark.landmarks[0].support = {
            x: freeCell.col * cellSize,
            y: freeCell.row * cellSize,
            w: cellSize,
            h: cellSize
        };
    }
    const badLandmarkResult = WorldComposer.validate(badLandmark, options);
    assert.strictEqual(badLandmarkResult.ok, false);
    assert.ok(badLandmarkResult.errors.some((message) => /support covers walkable cell/.test(message)));
});

test('handles irregular wall rectangles without losing coverage', () => {
    const walls = [
        { x: 0, y: 0, width: 25, height: 25 },
        { x: 25, y: 0, width: 25, height: 25 },
        { x: 50, y: 0, width: 25, height: 25 },
        { x: 37, y: 88, width: 80, height: 30 },
        { x: 150, y: 150, width: 25, height: 25 }
    ];
    const plan = WorldComposer.compose({
        biomeId: 'verdant-ruins',
        walls,
        cellSize: 25,
        world: { width: 500, height: 500 }
    });
    const validation = WorldComposer.validate(plan, { walls, cellSize: 25 });
    assert.strictEqual(validation.ok, true, JSON.stringify(validation.errors));
    assert.ok(plan.barrierRuns.length >= 2);
});

test('empty wall sets compose to an empty, valid plan', () => {
    const plan = WorldComposer.compose({
        biomeId: 'verdant-ruins',
        walls: [],
        cellSize: 25,
        world: { width: 500, height: 500 }
    });
    assert.strictEqual(plan.barrierRuns.length, 0);
    assert.strictEqual(plan.landmarks.length, 0);
    assert.strictEqual(WorldComposer.validate(plan, { walls: [], cellSize: 25 }).ok, true);
});

test('rejects an unknown biome instead of silently borrowing another kit', () => {
    assert.throws(() => WorldComposer.compose({
        biomeId: 'not-a-real-biome',
        walls: [],
        cellSize: 25
    }), /unknown biome/);
});

test('explicit seeds are stable and change visual variation', () => {
    const { map } = composeFor('classic');
    const base = {
        biomeId: 'verdant-ruins',
        walls: map.walls,
        cellSize: 25,
        world: { width: 3000, height: 3000 }
    };
    const a = WorldComposer.compose(Object.assign({}, base, { seed: 12345 }));
    const b = WorldComposer.compose(Object.assign({}, base, { seed: 12345 }));
    const c = WorldComposer.compose(Object.assign({}, base, { seed: 54321 }));
    assert.strictEqual(a.seed, 12345);
    assert.strictEqual(JSON.stringify(a), JSON.stringify(b));
    assert.notStrictEqual(JSON.stringify(a.barrierRuns), JSON.stringify(c.barrierRuns));
});

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exitCode = failed ? 1 : 0;
