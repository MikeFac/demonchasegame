import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { chromium } from 'playwright';

const baseUrl = process.argv[2] || 'http://127.0.0.1:3500/';
const outputDirectory = path.resolve(process.argv[3] || 'output/web-game/character-orientation');
fs.mkdirSync(outputDirectory, { recursive: true });

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 920, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push('page: ' + error.message));
page.on('console', (message) => {
    if (message.type() === 'error') errors.push('console: ' + message.text());
});

try {
    await page.addInitScript(() => {
        localStorage.setItem('hasVisited', 'true');
        localStorage.setItem('dcgame_speedTooltipShown', 'true');
        localStorage.setItem('dcgame_speedPromptShown', 'true');
        localStorage.setItem('hasSeenTutorial', 'true');
    });
    const url = new URL(baseUrl);
    url.searchParams.set('viewMode', 'third-person');
    await page.goto(url.href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
        const splash = document.getElementById('splashScreen');
        return !splash || getComputedStyle(splash).display === 'none';
    }, null, { timeout: 8000 }).catch(() => {});
    await page.waitForFunction(() => typeof window.startMission === 'function', null, { timeout: 30000 });
    await page.evaluate(() => window.startMission('chapter4', 'jesus-01'));
    await page.waitForFunction(() => {
        const stats = window.lowPoly3DStats;
        const renderer = window.lowPoly3DRenderer;
        if (window.gameMode !== 'game' || !stats || !renderer) return false;
        const manifest = renderer.assetManifest;
        if (!manifest || !stats.entities?.players) return false;
        return Object.entries(manifest.assets || {}).every(([key, config]) =>
            !config?.source || renderer.assetPrototypes.has(key) || renderer.assetLoadFailures.has(key));
    }, null, { timeout: 30000 });
    await page.waitForTimeout(350);

    const result = await page.evaluate(() => {
        const renderer = window.lowPoly3DRenderer;
        const THREE = window.THREE;
        const playerGroup = renderer.entityMaps.players.get(playerCode) || Array.from(renderer.entityMaps.players.values())[0];
        if (!playerGroup) return { error: 'player mesh not found' };

        function findSkinnedRoot(wrapper) {
            for (const child of wrapper.children) {
                let hasSkinnedMesh = false;
                child.traverse((node) => {
                    if (node.isSkinnedMesh) hasSkinnedMesh = true;
                });
                if (hasSkinnedMesh) return child;
            }
            return null;
        }

        function frontVector(wrapper) {
            const modelRoot = findSkinnedRoot(wrapper);
            if (!modelRoot) return null;
            const quaternion = new THREE.Quaternion();
            modelRoot.getWorldQuaternion(quaternion);
            return new THREE.Vector3(1, 0, 0).applyQuaternion(quaternion);
        }

        const playerChecks = [];
        const walkStates = [];
        const playerActions = playerGroup.userData.assetAnimation
            ? Array.from(playerGroup.userData.assetAnimation.actions.keys()).sort()
            : [];
        const angles = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
        const previous = {
            viewAngle: player.viewAngle,
            isMoving: player.isMoving,
            isAttacking: player.isAttacking,
            health: player.health
        };
        for (const angle of angles) {
            player.viewAngle = angle;
            player.isMoving = false;
            player.isAttacking = false;
            player.health = 100;
            renderer._updatePlayerMesh(playerGroup, player, true);
            playerGroup.updateMatrixWorld(true);
            const front = frontVector(playerGroup);
            const expected = { x: Math.cos(angle), z: Math.sin(angle) };
            const dot = front ? front.x * expected.x + front.z * expected.z : -1;
            playerChecks.push({
                angle,
                front: front ? { x: Number(front.x.toFixed(4)), y: Number(front.y.toFixed(4)), z: Number(front.z.toFixed(4)) } : null,
                expected,
                dot: Number(dot.toFixed(4))
            });

            player.isMoving = true;
            renderer._updatePlayerMesh(playerGroup, player, true);
            const state = playerGroup.userData.assetAnimation;
            walkStates.push({
                angle,
                current: state?.current || null,
                hasWalkAction: !!state?.actions?.has('walk'),
                walkRunning: !!state?.actions?.get('walk')?.isRunning()
            });
        }
        Object.assign(player, previous);
        renderer._updatePlayerMesh(playerGroup, player, true);

        const monsterChecks = [];
        Object.entries(renderer.assetManifest?.assets || {}).forEach(([assetKey, config]) => {
            if (!assetKey.startsWith('monster.') || !renderer.assetPrototypes.has(assetKey)) return;
            const wrapper = renderer._createAuthoredEntity(assetKey);
            if (!wrapper) return;
            const cases = [
                { playerOffset: { x: -110, y: 0 }, label: 'west' },
                { playerOffset: { x: 0, y: 130 }, label: 'south' }
            ];
            const samples = [];
            for (const item of cases) {
                wrapper.rotation.y = Math.atan2(item.playerOffset.x, item.playerOffset.y);
                wrapper.updateMatrixWorld(true);
                const front = frontVector(wrapper);
                const expectedX = item.playerOffset.x;
                const expectedY = item.playerOffset.y;
                const length = Math.hypot(expectedX, expectedY);
                const dot = front
                    ? (front.x * expectedX / length) + (front.z * expectedY / length)
                    : -1;
                samples.push({ label: item.label, dot: Number(dot.toFixed(4)) });
            }
            monsterChecks.push({
                assetKey,
                rotationY: config.rotationY,
                expectedActions: Array.from(new Set(config.clips || [])).sort(),
                actions: wrapper.userData.assetAnimation
                    ? Array.from(wrapper.userData.assetAnimation.actions.keys()).sort()
                    : [],
                samples
            });
            renderer._disposeEntityObject(wrapper);
        });

        return {
            player: playerChecks,
            walk: walkStates,
            playerActions,
            monsters: monsterChecks,
            convention: renderer.assetManifest?.characterConvention || null
        };
    });

    const failures = [];
    if (result.error) failures.push(result.error);
    (result.player || []).forEach((check) => {
        if (!(check.dot >= 0.999)) failures.push(`player angle ${check.angle} faces the wrong way (dot ${check.dot})`);
    });
    (result.walk || []).forEach((state) => {
        if (!state.walkRunning || state.current !== 'walk') {
            failures.push(`player walk state at angle ${state.angle} is ${JSON.stringify(state)}`);
        }
    });
    if (!(result.player || []).length) failures.push('no player orientation checks ran');
    if (!(result.monsters || []).length) failures.push('no authored monster orientation checks ran');
    const expectedRoles = ['attack', 'death', 'hit', 'idle', 'walk'];
    if (JSON.stringify(result.playerActions || []) !== JSON.stringify(expectedRoles)) {
        failures.push(`player animation roles are ${JSON.stringify(result.playerActions)}, expected ${JSON.stringify(expectedRoles)}`);
    }
    (result.monsters || []).forEach((check) => {
        check.samples.forEach((sample) => {
            if (!(sample.dot >= 0.999)) {
                failures.push(`${check.assetKey} (${sample.label}) faces the wrong way (dot ${sample.dot})`);
            }
        });
        if (Math.abs(check.rotationY + 1.5708) > 0.0001) {
            failures.push(`${check.assetKey} rotationY is ${check.rotationY}, expected -1.5708`);
        }
        const expectedMonsterRoles = check.expectedActions || expectedRoles;
        if (JSON.stringify(check.actions || []) !== JSON.stringify(expectedMonsterRoles)) {
            failures.push(`${check.assetKey} animation roles are ${JSON.stringify(check.actions)}, expected ${JSON.stringify(expectedMonsterRoles)}`);
        }
    });
    if (errors.length) failures.push('browser errors: ' + errors.join(' | '));

    const report = { passed: failures.length === 0, failures, result, errors };
    fs.writeFileSync(path.join(outputDirectory, 'result.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({
        passed: report.passed,
        failures,
        playerChecks: result.player?.length || 0,
        monsterAssetsChecked: result.monsters?.length || 0,
        browserErrors: errors.length
    }, null, 2));
    if (failures.length) process.exitCode = 1;
} finally {
    await browser.close();
}
