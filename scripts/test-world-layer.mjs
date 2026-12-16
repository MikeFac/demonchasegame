import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { chromium } from 'playwright';

const baseUrl = process.argv[2] || 'http://127.0.0.1:3500/';
const outputDirectory = path.resolve(process.argv[3] || 'output/web-game/world-layer');
fs.mkdirSync(outputDirectory, { recursive: true });

const browser = await chromium.launch({ headless: true });
const failures = [];
const results = {};

function failure(message) {
    failures.push(message);
}

async function createPage(viewMode, biome, extraParams) {
    const context = await browser.newContext({ viewport: { width: 920, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push('page: ' + error.message));
    page.on('console', (message) => {
        if (message.type() === 'error') errors.push('console: ' + message.text());
    });
    await page.addInitScript(() => {
        localStorage.setItem('hasVisited', 'true');
        localStorage.setItem('dcgame_speedTooltipShown', 'true');
        localStorage.setItem('dcgame_speedPromptShown', 'true');
        localStorage.setItem('hasSeenTutorial', 'true');
    });
    const url = new URL(baseUrl);
    url.searchParams.set('viewMode', viewMode);
    if (biome) url.searchParams.set('biome', biome);
    if (extraParams) {
        Object.keys(extraParams).forEach((key) => url.searchParams.set(key, extraParams[key]));
    }
    await page.goto(url.href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
        const splash = document.getElementById('splashScreen');
        return !splash || getComputedStyle(splash).display === 'none';
    }, null, { timeout: 8000 }).catch(() => {});
    return { context, page, errors };
}

async function startMission(page, worldId, missionId, expectEnvironment) {
    await page.waitForFunction(() => typeof window.startMission === 'function', null, { timeout: 30000 });
    await page.evaluate(([world, mission]) => window.startMission(world, mission), [worldId, missionId]);
    await page.waitForFunction((expectEnv) => {
        const stats = window.lowPoly3DStats;
        if (window.gameMode !== 'game' || !stats || stats.renderer !== 'three' || !(stats.entities?.players > 0)) {
            return false;
        }
        if (!expectEnv) return true;
        return !!stats.environment && stats.environment.barrierRuns > 0;
    }, expectEnvironment, { timeout: 30000 });
    await page.waitForTimeout(450);
}

async function capture(page, name) {
    const canvas = page.locator('#gameCanvas');
    const box = await canvas.boundingBox();
    if (box) {
        await page.screenshot({
            path: path.join(outputDirectory, name + '.png'),
            clip: { x: box.x, y: box.y, width: box.width, height: box.height }
        });
    }
    await page.locator('#worldCanvas3D').screenshot({ path: path.join(outputDirectory, name + '-world.png') });
}

function validateEnvironmentSample(sample, label, expectedBiome = 'verdant-ruins') {
    const env = sample.environment;
    if (!env) {
        failure(`${label}: environment stats are missing`);
        return;
    }
    if (env.biomeId !== expectedBiome) failure(`${label}: biome is ${env.biomeId}`);
    if (!(env.barrierRuns > 0)) failure(`${label}: no barrier runs`);
    if (!(env.environmentTriangles <= 30000)) {
        failure(`${label}: environment triangles ${env.environmentTriangles} exceed 30000`);
    }
    if (!(env.meshCount <= 10)) failure(`${label}: environment mesh count ${env.meshCount} is too high`);
    if (!(sample.stats.calls <= 100)) failure(`${label}: total calls ${sample.stats.calls} exceed 100`);
    if (!(sample.stats.triangles <= 150000)) failure(`${label}: total triangles ${sample.stats.triangles} exceed 150000`);
    if (!sample.validation || !sample.validation.ok) {
        failure(`${label}: barrier honesty check failed: ${JSON.stringify(sample.validation?.errors || [])}`);
    }
    if (!sample.floorHidden) failure(`${label}: legacy floor is still visible`);
    if (!sample.gridHidden) failure(`${label}: legacy grid is still visible`);
    if (!sample.legacyWallsCleared) failure(`${label}: legacy wall mesh is still attached`);
    if (!sample.hasEnvironmentGroup) failure(`${label}: scene has no environment group`);
    if (!sample.hasBarrierMesh) failure(`${label}: scene has no barrier mesh`);
    if (!sample.hasGroundMesh) failure(`${label}: scene has no ground mesh`);
    if (!sample.hasHorizonMesh) failure(`${label}: scene has no horizon mesh`);
    if (!(sample.cameraWallCells > 0)) failure(`${label}: camera wall grid is empty`);
}

async function sampleEnvironment(page) {
    return page.evaluate(() => {
        const renderer = window.lowPoly3DRenderer;
        const stats = window.lowPoly3DStats;
        const environment = renderer.scene.getObjectByName('environment');
        const plan = renderer.environmentPlan;
        const validation = plan
            ? window.WorldComposer.validate(plan, { walls: clientWalls, cellSize: Constants.CELL_SIZE })
            : null;
        return {
            environment: stats.environment || null,
            stats: {
                calls: stats.calls,
                triangles: stats.triangles,
                points: stats.points,
                walls: stats.walls
            },
            validation,
            floorHidden: !!renderer.floor && renderer.floor.visible === false,
            gridHidden: !!renderer.legacyGrid && renderer.legacyGrid.visible === false,
            legacyWallsCleared: renderer.wallMesh === null,
            hasEnvironmentGroup: !!environment,
            hasBarrierMesh: !!environment && !!environment.getObjectByName('environment-barriers'),
            hasGroundMesh: !!environment && !!environment.getObjectByName('environment-ground'),
            hasHorizonMesh: !!environment && !!environment.getObjectByName('environment-horizon'),
            cameraWallCells: renderer.cameraWallCells ? renderer.cameraWallCells.size : 0,
            childNames: environment ? environment.children.map((child) => child.name) : [],
            biomeId: renderer.environmentBiomeId,
            landmarkKinds: plan && Array.isArray(plan.landmarks) ? plan.landmarks.map((landmark) => landmark.kind) : [],
            barrierFamilies: plan && Array.isArray(plan.barrierRuns)
                ? Array.from(new Set(plan.barrierRuns.map((run) => run.family)))
                : [],
            spawn: {
                x: Number.isFinite(gameState.spawnX) ? gameState.spawnX : null,
                y: Number.isFinite(gameState.spawnY) ? gameState.spawnY : null
            },
            player: { x: Math.round(player.x), y: Math.round(player.y) },
            terrainTheme: gameState.terrainTheme,
            urlBiome: new URLSearchParams(window.location.search).get('biome')
        };
    });
}

async function testBiomeOverrideThirdPerson() {
    const { context, page, errors } = await createPage('third-person', 'verdant-ruins');
    try {
        await startMission(page, 'chapter4', 'jesus-01', true);
        const sample = await sampleEnvironment(page);
        results.biomeOverride = sample;
        validateEnvironmentSample(sample, 'biome override');
        if (sample.childNames.filter((name) => name).length < 4) {
            failure('biome override: expected ground, barriers, horizon and ambient children');
        }
        await capture(page, 'verdant-third-person');
        if (errors.length) failure('biome override browser errors: ' + errors.join(' | '));
    } finally {
        await context.close();
    }
}

async function testForestThemeResolvesWithoutQuery() {
    const { context, page, errors } = await createPage('third-person', null);
    try {
        await startMission(page, 'chapter4', 'jesus-01', true);
        const sample = await sampleEnvironment(page);
        results.forestAlias = sample;
        validateEnvironmentSample(sample, 'forest alias');
        if (sample.terrainTheme !== 'forest') failure(`forest alias: terrainTheme is ${sample.terrainTheme}`);
        if (sample.urlBiome !== null) failure('forest alias: test unexpectedly used a biome query override');
        if (sample.biomeId !== 'verdant-ruins') failure('forest alias: forest did not resolve to Verdant Ruins');
        if (!(sample.spawn.x != null && sample.spawn.y != null)) {
            failure('forest alias: spawn anchor was not stored from the walls event');
        }
        if (sample.player.x !== sample.spawn.x || sample.player.y !== sample.spawn.y) {
            // Players can move during the 450 ms sample window; flag only wildly wrong teleports.
            const drift = Math.hypot(sample.player.x - sample.spawn.x, sample.player.y - sample.spawn.y);
            if (drift > 80) failure(`forest alias: player is far from recorded spawn (${drift.toFixed(1)})`);
        }
        await capture(page, 'forest-alias-third-person');
        if (errors.length) failure('forest alias browser errors: ' + errors.join(' | '));
    } finally {
        await context.close();
    }
}

async function testOpenLayoutUsesEnvironment() {
    const { context, page, errors } = await createPage('third-person', 'verdant-ruins');
    try {
        await startMission(page, 'chapter4', 'jesus-03', true);
        const sample = await sampleEnvironment(page);
        results.openLayout = sample;
        validateEnvironmentSample(sample, 'open layout');
        if (!sample.validation.ok) failure('open layout: validation failed');
        await capture(page, 'verdant-open-third-person');
        if (errors.length) failure('open layout browser errors: ' + errors.join(' | '));
    } finally {
        await context.close();
    }
}

async function testLegacyFallbackRemainsIntact() {
    // The stone theme now has a Highland Meadows kit. Keep the legacy path
    // covered explicitly with the older ?theme= debug override on a stone map.
    const { context, page, errors } = await createPage('third-person', null, { theme: 'stone' });
    try {
        await startMission(page, 'chapter1', 'faith-01', false);
        const result = await page.evaluate(() => ({
            environment: window.lowPoly3DStats.environment || null,
            walls: window.lowPoly3DStats.walls,
            floorVisible: !!window.lowPoly3DRenderer.floor && window.lowPoly3DRenderer.floor.visible,
            wallMeshAttached: !!window.lowPoly3DRenderer.wallMesh,
            terrainTheme: gameState.terrainTheme
        }));
        results.legacyFallback = result;
        if (result.environment !== null) failure('legacy fallback: environment layer should be inactive');
        if (!result.floorVisible) failure('legacy fallback: legacy floor is hidden');
        if (!result.wallMeshAttached) failure('legacy fallback: legacy walls are missing');
        if (!(result.walls && result.walls.merged > 0)) failure('legacy fallback: legacy wall stats are missing');
        if (result.terrainTheme !== 'stone') failure(`legacy fallback: expected stone theme, got ${result.terrainTheme}`);
        if (errors.length) failure('legacy fallback browser errors: ' + errors.join(' | '));
    } finally {
        await context.close();
    }
}

async function testSunstoneEarthAliasThirdPerson() {
    const { context, page, errors } = await createPage('third-person', null);
    try {
        // intro-01 carries worldTheme "earth", which now resolves to Sunstone.
        await startMission(page, 'chapter0', 'intro-01', true);
        const sample = await sampleEnvironment(page);
        results.sunstoneAlias = sample;
        validateEnvironmentSample(sample, 'sunstone alias', 'sunstone-canyon');
        if (sample.terrainTheme !== 'earth') failure(`sunstone alias: terrainTheme is ${sample.terrainTheme}`);
        if (sample.urlBiome !== null) failure('sunstone alias: test unexpectedly used a biome query override');
        if (sample.biomeId !== 'sunstone-canyon') failure('sunstone alias: earth did not resolve to Sunstone Canyon');
        if (!sample.landmarkKinds.length || sample.landmarkKinds.some((kind) => kind !== 'sun-arch')) {
            failure(`sunstone alias: unexpected landmark kinds: ${JSON.stringify(sample.landmarkKinds)}`);
        }
        if (!sample.barrierFamilies.length || sample.barrierFamilies.some((family) => !['sandstone-cliff', 'sunbrick-ruin'].includes(family))) {
            failure(`sunstone alias: unexpected barrier families: ${JSON.stringify(sample.barrierFamilies)}`);
        }
        await capture(page, 'sunstone-alias-third-person');
        if (errors.length) failure('sunstone alias browser errors: ' + errors.join(' | '));
    } finally {
        await context.close();
    }
}

async function testSunstoneFirstPerson() {
    const { context, page, errors } = await createPage('first-person', 'sunstone-canyon');
    try {
        await startMission(page, 'chapter4', 'jesus-03', true);
        const sample = await sampleEnvironment(page);
        results.sunstoneFirstPerson = sample;
        validateEnvironmentSample(sample, 'sunstone first-person', 'sunstone-canyon');
        const profile = await page.evaluate(() => window.lowPoly3DRenderer.cameraProfile);
        if (profile !== 'first-person') failure(`sunstone first-person: profile is ${profile}`);
        await capture(page, 'sunstone-first-person');
        if (errors.length) failure('sunstone first-person browser errors: ' + errors.join(' | '));
    } finally {
        await context.close();
    }
}

async function testFrostspireCrystalAliasThirdPerson() {
    const { context, page, errors } = await createPage('third-person', null);
    try {
        // chapter3 carries the "crystal" theme, which now resolves to Frostspire.
        await startMission(page, 'chapter3', 'battle-01', true);
        const sample = await sampleEnvironment(page);
        results.frostspireAlias = sample;
        validateEnvironmentSample(sample, 'frostspire alias', 'frostspire');
        if (sample.terrainTheme !== 'crystal') failure(`frostspire alias: terrainTheme is ${sample.terrainTheme}`);
        if (sample.urlBiome !== null) failure('frostspire alias: test unexpectedly used a biome query override');
        if (sample.biomeId !== 'frostspire') failure('frostspire alias: crystal did not resolve to Frostspire');
        if (!sample.landmarkKinds.length || sample.landmarkKinds.some((kind) => kind !== 'frost-spire')) {
            failure(`frostspire alias: unexpected landmark kinds: ${JSON.stringify(sample.landmarkKinds)}`);
        }
        if (!sample.barrierFamilies.length || sample.barrierFamilies.some((family) => !['frosted-masonry', 'ice-crystal'].includes(family))) {
            failure(`frostspire alias: unexpected barrier families: ${JSON.stringify(sample.barrierFamilies)}`);
        }
        await capture(page, 'frostspire-alias-third-person');
        if (errors.length) failure('frostspire alias browser errors: ' + errors.join(' | '));
    } finally {
        await context.close();
    }
}

async function testFrostspireFirstPerson() {
    const { context, page, errors } = await createPage('first-person', 'frostspire');
    try {
        await startMission(page, 'chapter4', 'jesus-03', true);
        const sample = await sampleEnvironment(page);
        results.frostspireFirstPerson = sample;
        validateEnvironmentSample(sample, 'frostspire first-person', 'frostspire');
        const profile = await page.evaluate(() => window.lowPoly3DRenderer.cameraProfile);
        if (profile !== 'first-person') failure(`frostspire first-person: profile is ${profile}`);
        if (!sample.environment || sample.environment.ambientPoints !== 56) {
            failure(`frostspire first-person: expected snow ambient points, got ${sample.environment?.ambientPoints}`);
        }
        await capture(page, 'frostspire-first-person');
        if (errors.length) failure('frostspire first-person browser errors: ' + errors.join(' | '));
    } finally {
        await context.close();
    }
}

async function testHighlandStoneAliasThirdPerson() {
    const { context, page, errors } = await createPage('third-person', null);
    try {
        // chapter1 carries the "stone" theme, which now resolves to Highland Meadows.
        await startMission(page, 'chapter1', 'faith-01', true);
        const sample = await sampleEnvironment(page);
        results.highlandAlias = sample;
        validateEnvironmentSample(sample, 'highland stone alias', 'highland-meadows');
        if (sample.terrainTheme !== 'stone') failure(`highland stone alias: terrainTheme is ${sample.terrainTheme}`);
        if (sample.urlBiome !== null) failure('highland stone alias: test unexpectedly used a biome query override');
        if (sample.biomeId !== 'highland-meadows') failure('highland stone alias: stone did not resolve to Highland Meadows');
        if (!sample.landmarkKinds.length || sample.landmarkKinds.some((kind) => kind !== 'stone-circle')) {
            failure(`highland stone alias: unexpected landmark kinds: ${JSON.stringify(sample.landmarkKinds)}`);
        }
        if (!sample.barrierFamilies.length || sample.barrierFamilies.some((family) => !['grassy-hill', 'limestone-cliff'].includes(family))) {
            failure(`highland stone alias: unexpected barrier families: ${JSON.stringify(sample.barrierFamilies)}`);
        }
        await capture(page, 'highland-stone-third-person');
        if (errors.length) failure('highland stone alias browser errors: ' + errors.join(' | '));
    } finally {
        await context.close();
    }
}

async function testHighlandFirstPerson() {
    const { context, page, errors } = await createPage('first-person', 'highland-meadows');
    try {
        await startMission(page, 'chapter4', 'jesus-03', true);
        const sample = await sampleEnvironment(page);
        results.highlandFirstPerson = sample;
        validateEnvironmentSample(sample, 'highland first-person', 'highland-meadows');
        const profile = await page.evaluate(() => window.lowPoly3DRenderer.cameraProfile);
        if (profile !== 'first-person') failure(`highland first-person: profile is ${profile}`);
        if (!sample.environment || sample.environment.ambientPoints !== 56) {
            failure(`highland first-person: expected pollen ambient points, got ${sample.environment?.ambientPoints}`);
        }
        await capture(page, 'highland-first-person');
        if (errors.length) failure('highland first-person browser errors: ' + errors.join(' | '));
    } finally {
        await context.close();
    }
}

async function testHighlandCityBudget() {
    // The city map is the densest barrier case; keep the Highland budget
    // regression covered rather than relying only on sparse mission maps.
    const { context, page, errors } = await createPage('third-person', 'highland-meadows');
    try {
        await startMission(page, 'chapter3', 'battle-01', true);
        const sample = await sampleEnvironment(page);
        results.highlandCityBudget = sample;
        validateEnvironmentSample(sample, 'highland city budget', 'highland-meadows');
        if (errors.length) failure('highland city budget browser errors: ' + errors.join(' | '));
    } finally {
        await context.close();
    }
}

async function testFirstPersonAndContextRecovery() {
    const { context, page, errors } = await createPage('first-person', 'verdant-ruins');
    try {
        await startMission(page, 'chapter4', 'jesus-01', true);
        const initial = await sampleEnvironment(page);
        const firstPerson = await page.evaluate(() => ({
            profile: window.lowPoly3DRenderer.cameraProfile,
            localPlayerVisible: JSON.parse(window.render_game_to_text()).camera.localPlayerVisible
        }));
        await capture(page, 'verdant-first-person');

        await page.evaluate(() => window.lowPoly3DRenderer.webgl.forceContextLoss());
        await page.waitForFunction(() => window.lowPoly3DStats?.renderer === 'three-snapshot-recovery', null, { timeout: 10000 });
        const lost = await page.evaluate(() => ({
            viewMode: window.lowPoly3DRenderer.viewMode,
            cameraProfile: window.lowPoly3DRenderer.cameraProfile,
            signature: window.lowPoly3DRenderer.recoverySnapshotSignature,
            fallback: JSON.parse(window.render_game_to_text()).fallback,
            recoveryDisplay: getComputedStyle(document.getElementById('worldCanvasRecovery')).display,
            environment: window.lowPoly3DStats.environment || null
        }));
        await page.evaluate(() => window.lowPoly3DRenderer.webgl.forceContextRestore());
        await page.waitForFunction(() => {
            const stats = window.lowPoly3DStats;
            return stats?.context?.restores >= 1 && !stats.context.lost && stats.renderer === 'three';
        }, null, { timeout: 10000 });
        await page.waitForTimeout(350);
        const restored = await sampleEnvironment(page);
        results.firstPerson = {
            initial,
            firstPerson,
            lost,
            restored,
            errors
        };

        validateEnvironmentSample(initial, 'first-person initial');
        if (firstPerson.profile !== 'first-person' || firstPerson.localPlayerVisible !== false) {
            failure('first-person: local player or camera profile is wrong');
        }
        if (lost.viewMode !== 'first-person' || lost.cameraProfile !== 'first-person' ||
            !String(lost.signature).startsWith('first-person:first-person:') ||
            lost.fallback !== 'last-first-person-frame' || lost.recoveryDisplay === 'none' ||
            !lost.environment) {
            failure(`first-person: context-loss recovery state is wrong: ${JSON.stringify(lost)}`);
        }
        validateEnvironmentSample(restored, 'first-person restored');
        if (!restored.environment || restored.environment.key !== initial.environment.key) {
            failure('first-person: environment key changed across context recovery');
        }
        if (errors.length) failure('first-person browser errors: ' + errors.join(' | '));
    } finally {
        await context.close();
    }
}

try {
    await testBiomeOverrideThirdPerson();
    await testForestThemeResolvesWithoutQuery();
    await testOpenLayoutUsesEnvironment();
    await testLegacyFallbackRemainsIntact();
    await testSunstoneEarthAliasThirdPerson();
    await testSunstoneFirstPerson();
    await testFrostspireCrystalAliasThirdPerson();
    await testFrostspireFirstPerson();
    await testHighlandStoneAliasThirdPerson();
    await testHighlandFirstPerson();
    await testHighlandCityBudget();
    await testFirstPersonAndContextRecovery();
} finally {
    await browser.close();
}

const report = { passed: failures.length === 0, failures, results };
fs.writeFileSync(path.join(outputDirectory, 'result.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({
    passed: report.passed,
    failures,
    highlights: {
        biomeOverride: results.biomeOverride?.environment,
        forestAlias: results.forestAlias?.environment,
        openLayout: results.openLayout?.environment,
        sunstoneAlias: results.sunstoneAlias?.environment,
        sunstoneFirstPerson: results.sunstoneFirstPerson?.environment,
        frostspireAlias: results.frostspireAlias?.environment,
        frostspireFirstPerson: results.frostspireFirstPerson?.environment,
        highlandAlias: results.highlandAlias?.environment,
        highlandFirstPerson: results.highlandFirstPerson?.environment,
        highlandCityBudget: results.highlandCityBudget?.environment,
        firstPersonRestored: results.firstPerson?.restored?.environment
    }
}, null, 2));
if (failures.length) process.exitCode = 1;
