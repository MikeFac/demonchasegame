#!/usr/bin/env node
/**
 * Resumable Tripo roster runner for the remaining authored demon models.
 *
 * This wraps the proven single-character scripts:
 *   - scripts/tripo-v3-image-to-model.mjs   (P1 body, 50 credits)
 *   - scripts/tripo-v3-rig-and-animate.mjs  (biped rig 25 + five clips 50)
 *
 * By default it is a read-only plan (it only queries the Tripo balance).
 * Paid generation requires `--execute`.
 *
 * Usage:
 *   node scripts/tripo-generate-demon-roster.mjs
 *   node scripts/tripo-generate-demon-roster.mjs --only Unbelief
 *   node scripts/tripo-generate-demon-roster.mjs --variants b
 *   node scripts/tripo-generate-demon-roster.mjs --execute --allow-partial
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tripoRoot = path.join(projectRoot, 'output', 'tripo');
const imageRoot = path.join(projectRoot, 'output', 'imagegen', 'demon-reference-candidates-gpt-image-2');
const manifestPath = path.join(projectRoot, 'public', 'assets', '3d', 'manifest.json');
const apiBase = 'https://openapi.tripo3d.ai/v3';

const COSTS = { body: 50, rig: 25, animations: 50 };
const RIG_MODEL = 'v2.5-20260210';
const RIG_SPEC = 'tripo';
const P1_MODEL = 'P1-20260311';

// Regular demon roster in the order used by the game's DEMON_TYPES map.
// Goliath is deliberately absent from this regular-demon batch, but its
// generated Tripo output is retained for the separate David & Goliath story
// boss rather than discarded.
//
// Variants come from the README first-pass shortlist, except that the six
// already-integrated demons were produced from B references. New runs default
// to the shortlist; pass `--variants b` to keep all new characters on B.
const ROSTER = [
    { type: 'Fear', shortlist: 'b' },
    { type: 'Condemnation', shortlist: 'b' },
    { type: 'Unbelief', shortlist: 'b' },
    { type: 'Ignorance', shortlist: 'b' },
    { type: 'Depression', shortlist: 'a' },
    { type: 'Strife', shortlist: 'b' },
    { type: 'Confusion', shortlist: 'b' },
    { type: 'Infirmity', shortlist: 'a' },
    { type: 'Doubt', shortlist: 'b' },
    { type: 'Deception', shortlist: 'b' },
    { type: 'Despair', shortlist: 'a' },
    { type: 'Pride', shortlist: 'a' },
    { type: 'Temptation', shortlist: 'b' },
    { type: 'Poverty', shortlist: 'a' },
    { type: 'Shame', shortlist: 'b' },
    { type: 'Blindness', shortlist: 'a' },
    { type: 'Swarm', shortlist: 'a' }
];

function parseArgs(argv) {
    const options = { execute: false, allowPartial: false, variants: 'shortlist', only: null, date: null, noAnimations: false };
    const today = new Date();
    options.date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    for (let index = 0; index < argv.length; index++) {
        const arg = argv[index];
        if (arg === '--execute') options.execute = true;
        else if (arg === '--allow-partial') options.allowPartial = true;
        else if (arg === '--no-animations') options.noAnimations = true;
        else if (arg === '--variants') options.variants = String(argv[++index] || '').toLowerCase();
        else if (arg.startsWith('--variants=')) options.variants = arg.split('=').slice(1).join('=').toLowerCase();
        else if (arg === '--only') options.only = String(argv[++index] || '').toLowerCase();
        else if (arg.startsWith('--only=')) options.only = arg.split('=').slice(1).join('=').toLowerCase();
        else if (arg === '--date') options.date = String(argv[++index] || '');
        else if (arg.startsWith('--date=')) options.date = arg.split('=').slice(1).join('=');
        else if (arg === '--help' || arg === '-h') options.help = true;
        else throw new Error(`Unknown option: ${arg}`);
    }
    if (!['shortlist', 'b'].includes(options.variants)) {
        throw new Error('--variants must be "shortlist" or "b"');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(options.date)) {
        throw new Error('--date must use YYYY-MM-DD');
    }
    return options;
}

function readJson(filename) {
    try {
        return JSON.parse(fs.readFileSync(filename, 'utf8'));
    } catch {
        return null;
    }
}

function exists(filename) {
    return fs.existsSync(filename);
}

function readManifest() {
    return readJson(manifestPath) || { assets: {} };
}

function existingOutputFor(type) {
    const prefix = type.toLowerCase() + '-';
    if (!exists(tripoRoot)) return null;
    const dirs = fs.readdirSync(tripoRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name.startsWith(prefix))
        .map((entry) => path.join(tripoRoot, entry.name))
        .sort();
    // Prefer a directory that already has an animated result, then a rigged or
    // modelled result. This makes reruns resume the most complete attempt.
    for (const dir of dirs) {
        if (exists(path.join(dir, 'rigged-and-animated', 'animations', 'model_url.glb'))) return dir;
    }
    for (const dir of dirs) {
        if (exists(path.join(dir, 'rigged-and-animated', 'rig', 'model_url.glb'))) return dir;
    }
    for (const dir of dirs) {
        if (exists(path.join(dir, 'model_url.glb'))) return dir;
    }
    return null;
}

function stateFor(type) {
    const manifest = readManifest();
    const key = 'monster.' + type.toLowerCase();
    const integrated = !!(manifest.assets && manifest.assets[key] && manifest.assets[key].source);
    const outputDir = existingOutputFor(type);
    const body = !!(outputDir && exists(path.join(outputDir, 'model_url.glb')));
    const rig = !!(outputDir && exists(path.join(outputDir, 'rigged-and-animated', 'rig', 'model_url.glb')));
    const animated = !!(outputDir && exists(path.join(outputDir, 'rigged-and-animated', 'animations', 'model_url.glb')));
    return { integrated, outputDir, body, rig, animated };
}

function plannedSteps(state, noAnimations) {
    const steps = [];
    if (!state.body) steps.push('body');
    if (!state.rig) steps.push('rig');
    if (!noAnimations && !state.animated) steps.push('animations');
    return steps;
}

function plannedCost(steps) {
    return steps.reduce((sum, step) => sum + COSTS[step], 0);
}

function availableOutputDir(baseDir) {
    if (!exists(baseDir)) return baseDir;
    for (let attempt = 2; attempt < 100; attempt++) {
        const candidate = `${baseDir}-r${attempt}`;
        if (!exists(candidate)) return candidate;
    }
    throw new Error(`No available output directory name near ${baseDir}`);
}

async function fetchBalance() {
    const key = process.env.TRIPO_API_KEY;
    if (!key || !key.startsWith('tsk_')) {
        throw new Error('TRIPO_API_KEY is missing or is not a Tripo API key');
    }
    const response = await fetch(`${apiBase}/account/balance`, {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(30_000)
    });
    const body = await response.json().catch(() => null);
    if (!response.ok || !body || body.code !== 0) {
        throw new Error(`Tripo balance check failed (${response.status}: ${body?.message || response.statusText})`);
    }
    return Number(body.data?.balance);
}

function runNode(script, env, label) {
    console.log(`\n▶ ${label}`);
    const result = spawnSync(process.execPath, [path.join(projectRoot, 'scripts', script)], {
        cwd: projectRoot,
        env: Object.assign({}, process.env, env),
        stdio: 'inherit'
    });
    if (result.status !== 0) {
        throw new Error(`${label} failed with exit code ${result.status}`);
    }
}

function printHelp() {
    console.log(`Usage: node scripts/tripo-generate-demon-roster.mjs [options]

Options:
  --execute            Actually submit paid Tripo work (default is a dry-run plan)
  --allow-partial      Process as many complete demons as the balance covers
  --no-animations      Stop after body + rig (75 credits); defer the 50-credit animation pass
  --variants b         Use all B reference images instead of the README shortlist
  --only <Type>        Limit the plan/run to one demon type, e.g. --only Unbelief
  --date <YYYY-MM-DD>  Date suffix for new output directories
`);
}

async function main() {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
        printHelp();
        return;
    }

    const states = [];
    for (const entry of ROSTER) {
        if (options.only && entry.type.toLowerCase() !== options.only) continue;
        const variant = options.variants === 'b' ? 'b' : entry.shortlist;
        const imagePath = path.join(imageRoot, `${entry.type.toLowerCase()}-${variant}.png`);
        const state = stateFor(entry.type);
        const steps = state.integrated ? [] : plannedSteps(state, options.noAnimations);
        const proposedDir = state.outputDir || (state.integrated
            ? null
            : availableOutputDir(path.join(tripoRoot, `${entry.type.toLowerCase()}-${variant}-p1-5000-${options.date}`)));
        states.push({
            ...entry,
            key: 'monster.' + entry.type.toLowerCase(),
            variant,
            imagePath,
            imageExists: exists(imagePath),
            state,
            proposedDir,
            steps,
            cost: plannedCost(steps)
        });
    }

    if (!states.length) {
        console.log('No matching demon types.');
        return;
    }

    const pending = states.filter((entry) => entry.steps.length > 0);
    const totalCost = pending.reduce((sum, entry) => sum + entry.cost, 0);
    let balance = null;
    let balanceError = null;
    try {
        balance = await fetchBalance();
    } catch (error) {
        balanceError = error.message;
    }

    console.log(`Tripo demon roster — ${options.execute ? 'EXECUTE' : 'DRY RUN'}`);
    console.log(`Date suffix: ${options.date}`);
    console.log(`Reference selection: ${options.variants === 'b' ? 'all B' : 'README shortlist'}`);
    console.log(`Scope: ${options.noAnimations ? 'body + rig only (animations deferred)' : 'body + rig + animations'}`);
    console.log(`Balance: ${balance == null ? 'unavailable (' + balanceError + ')' : balance + ' credits'}`);
    console.log('');
    console.log('Type          Variant  State                       Next steps              Cost   Image');
    for (const entry of states) {
        const stateLabel = entry.state.integrated
            ? 'integrated'
            : entry.state.animated
                ? 'animated'
                : entry.state.rig
                    ? 'rigged'
                    : entry.state.body
                        ? 'body'
                        : 'missing';
        console.log(
            entry.type.padEnd(13) + '  ' +
            entry.variant.padEnd(7) + '  ' +
            stateLabel.padEnd(26) + '  ' +
            (entry.steps.length ? entry.steps.join('+') : 'none').padEnd(23) + '  ' +
            String(entry.cost).padStart(4) + '   ' +
            (entry.imageExists ? path.relative(projectRoot, entry.imagePath) : 'MISSING ' + path.relative(projectRoot, entry.imagePath))
        );
    }
    console.log('');
    console.log(`Pending demons: ${pending.length}; estimated cost: ${totalCost} credits.`);

    if (!pending.length) {
        console.log('Nothing to do — every selected demon is already within the selected scope.');
        return;
    }

    const missingImages = pending.filter((entry) => !entry.state.integrated && !entry.imageExists);
    if (missingImages.length) {
        console.log('Missing reference images: ' + missingImages.map((entry) => entry.type).join(', '));
        if (options.execute) throw new Error('Cannot execute with missing reference images.');
    }

    if (options.execute && balance == null) {
        throw new Error('Cannot execute without a verified Tripo balance. Check the API key and network, then retry.');
    }

    if (options.execute && !options.allowPartial && balance != null && balance < totalCost) {
        throw new Error(
            `Balance ${balance} credits cannot cover the full pending plan (${totalCost} credits). ` +
            'Top up the account, choose a subset with --only, or use --allow-partial.'
        );
    }

    if (!options.execute) {
        console.log('');
        console.log('Dry run only. No Tripo credits were spent.');
        if (balance != null && balance < totalCost) {
            console.log(`Shortfall for this plan: ${totalCost - balance} credits.`);
        }
        console.log('Re-run with --execute once the account has enough credits (or use --only <Type> for one demon).');
        return;
    }

    let remaining = balance == null ? Infinity : balance;
    let pausedForBalance = false;
    let processedCount = 0;
    for (const entry of pending) {
        if (entry.state.integrated) {
            console.log(`\n${entry.type}: already in the manifest; skipping (not regenerating).`);
            continue;
        }
        if (!entry.imageExists) throw new Error(`Missing reference image for ${entry.type}: ${entry.imagePath}`);
        if (remaining < entry.cost) {
            console.log(`\nStopping before ${entry.type}: needs ${entry.cost} credits, balance is ${remaining}.`);
            console.log('Top up the account, or select a specific demon with --only after checking the balance.');
            pausedForBalance = true;
            break;
        }

        const outputDir = entry.state.outputDir || entry.proposedDir;
        if (!entry.state.body) {
            if (remaining < COSTS.body) throw new Error(`Insufficient balance for ${entry.type} P1 body (${COSTS.body} credits).`);
            runNode('tripo-v3-image-to-model.mjs', {
                TRIPO_INPUT_IMAGE: path.relative(projectRoot, entry.imagePath),
                TRIPO_OUTPUT_DIR: path.relative(projectRoot, outputDir),
                TRIPO_MODEL: P1_MODEL,
                TRIPO_FACE_LIMIT: '5000',
                TRIPO_MAX_CREDITS: String(COSTS.body)
            }, `${entry.type}: P1 image-to-model`);
            if (!exists(path.join(outputDir, 'model_url.glb'))) {
                throw new Error(`${entry.type}: P1 body did not produce model_url.glb`);
            }
            remaining = await fetchBalance();
        }

        const needsRig = !entry.state.rig;
        const needsAnimations = !options.noAnimations && !entry.state.animated;
        if (needsRig || needsAnimations) {
            const nextCost = (needsRig ? COSTS.rig : 0) + (needsAnimations ? COSTS.animations : 0);
            if (remaining < nextCost) {
                throw new Error(`Insufficient balance for ${entry.type} rig/animation step (${nextCost} credits).`);
            }
            runNode('tripo-v3-rig-and-animate.mjs', {
                TRIPO_LOW_POLY_DIR: path.relative(projectRoot, outputDir),
                TRIPO_RIG_MODEL: RIG_MODEL,
                TRIPO_RIG_SPEC: RIG_SPEC,
                TRIPO_SKIP_ANIMATIONS: options.noAnimations ? '1' : '0'
            }, `${entry.type}: ${options.noAnimations ? 'rig only' : 'rig + animations'}`);
            const expectedFile = path.join(
                outputDir, 'rigged-and-animated', options.noAnimations ? 'rig' : 'animations', 'model_url.glb'
            );
            if (!exists(expectedFile)) {
                throw new Error(`${entry.type}: rig/animation step did not produce ${path.relative(projectRoot, expectedFile)}`);
            }
            remaining = await fetchBalance();
        }
        processedCount++;
    }

    if (pausedForBalance) {
        console.log(`\nBatch paused after ${processedCount} demon(s): not enough credits for the next one.`);
        if (processedCount === 0) process.exitCode = 1;
        return;
    }

    if (options.noAnimations) {
        console.log(`\nRig-only generation finished for ${processedCount} demon(s).`);
        console.log('Animations were intentionally deferred. Run the rig/animation step later without --no-animations.');
        return;
    }
    console.log(`\nRequested generation finished for ${processedCount} demon(s). Before integrating any result:`);
    console.log('1. Run the deformation test and review its contact sheet.');
    console.log('2. Copy accepted GLBs into public/assets/3d/models/ and add them to the manifest.');
    console.log('3. Verify orientation with the renderer convention and run the 3D tests.');
}

main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});
