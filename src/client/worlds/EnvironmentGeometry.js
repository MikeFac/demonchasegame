/**
 * EnvironmentGeometry — procedural Three.js geometry for the environment layer.
 *
 * The composer (WorldComposer) decides WHAT exists. This module only turns a
 * WorldPlan into Three.js buffers: barrier prisms, landmark trees, ground,
 * the 360-degree horizon strip and optional ambient motes. All vertex colours
 * are baked here; no textures are loaded for barriers or landmarks.
 */
(function () {
    'use strict';

    const TILE_WORLD_SIZE = 320;
    const HORIZON_RADIUS = 1350;
    const HORIZON_HEIGHT = 1500;
    const HORIZON_CENTER_Y = 250;
    const AMBIENT_SPAN_X = 900;
    const AMBIENT_SPAN_Z = 900;
    const AMBIENT_COUNT = 56;

    const BARRIER_BASE_COLORS = {
        'mossy-masonry': {
            baseDark: 0x111c18,
            base: 0x1c2a24,
            bodyLow: 0x2d3b34,
            bodyHigh: 0x45564d,
            cap: 0x284022,
            capTop: 0x334d2b,
            moss: 0x36552b
        },
        'hedge-ribbon': {
            baseDark: 0x0a1810,
            base: 0x102318,
            bodyLow: 0x18311f,
            bodyHigh: 0x224227,
            cap: 0x264827,
            capTop: 0x30572d,
            moss: 0x2d542a,
            lump: 0x264b27
        }
    };

    const CANOPY_COLORS = [0x19391f, 0x204526, 0x2a502c, 0x345b31, 0x3f6637];

    function clamp(value, low, high) {
        return value < low ? low : (value > high ? high : value);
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

    function cssHex(hex) {
        return '#' + (Number(hex) >>> 0).toString(16).padStart(6, '0');
    }

    function pushColor(target, color) {
        if (Array.isArray(color)) {
            target.push(color[0], color[1], color[2]);
        } else {
            target.push(color.r, color.g, color.b);
        }
    }

    /** Small accumulator that turns triangles/primitives into one BufferGeometry. */
    function MeshBuilder(THREE) {
        this.THREE = THREE;
        this.positions = [];
        this.normals = [];
        this.colors = [];
    }

    MeshBuilder.prototype.addTriangle = function (a, b, c, colorA, colorB, colorC) {
        const ux = b[0] - a[0];
        const uy = b[1] - a[1];
        const uz = b[2] - a[2];
        const vx = c[0] - a[0];
        const vy = c[1] - a[1];
        const vz = c[2] - a[2];
        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        const length = Math.hypot(nx, ny, nz);
        if (length < 1e-9) return;
        nx /= length;
        ny /= length;
        nz /= length;

        this.positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
        this.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
        pushColor(this.colors, colorA);
        pushColor(this.colors, colorB);
        pushColor(this.colors, colorC);
    };

    MeshBuilder.prototype.addQuad = function (a, b, c, d, colorA, colorB, colorC, colorD) {
        this.addTriangle(a, b, c, colorA, colorB, colorC);
        this.addTriangle(a, c, d, colorA, colorC, colorD);
    };

    MeshBuilder.prototype.addGeometry = function (geometry, colorForVertex) {
        const g = geometry.index ? geometry.toNonIndexed() : geometry;
        if (!g.attributes.normal) g.computeVertexNormals();
        const position = g.attributes.position;
        const normal = g.attributes.normal;
        for (let i = 0; i < position.count; i++) {
            const x = position.getX(i);
            const y = position.getY(i);
            const z = position.getZ(i);
            this.positions.push(x, y, z);
            this.normals.push(normal.getX(i), normal.getY(i), normal.getZ(i));
            pushColor(this.colors, colorForVertex(x, y, z, i));
        }
    };

    MeshBuilder.prototype.triangleCount = function () {
        return this.positions.length / 9;
    };

    MeshBuilder.prototype.toGeometry = function () {
        const geometry = new this.THREE.BufferGeometry();
        geometry.setAttribute('position', new this.THREE.Float32BufferAttribute(this.positions, 3));
        geometry.setAttribute('normal', new this.THREE.Float32BufferAttribute(this.normals, 3));
        geometry.setAttribute('color', new this.THREE.Float32BufferAttribute(this.colors, 3));
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
        return geometry;
    };

    function makeBarrierPalette(THREE, family, rng) {
        const raw = BARRIER_BASE_COLORS[family] || BARRIER_BASE_COLORS['mossy-masonry'];
        const palette = {};
        Object.keys(raw).forEach((key) => {
            const color = new THREE.Color(raw[key]);
            color.offsetHSL(
                (rng() - 0.5) * 0.012,
                (rng() - 0.5) * 0.06,
                (rng() - 0.5) * 0.045
            );
            palette[key] = color;
        });
        return palette;
    }

    function varyColor(THREE, hex, rng, hue, saturation, lightness) {
        const color = new THREE.Color(hex);
        color.offsetHSL(
            (rng() - 0.5) * hue,
            (rng() - 0.5) * saturation,
            (rng() - 0.5) * lightness
        );
        return color;
    }

    /**
     * Faceted prism with a dark base course, body, inset shoulder and a mossy
     * top cap. Geometry below head height stays inside the collision rectangle.
     */
    function appendPrism(builder, rect, height, palette, options) {
        const opts = options || {};
        const x0 = rect.x;
        const z0 = rect.y;
        const x1 = rect.x + rect.w;
        const z1 = rect.y + rect.h;
        const capHeight = Math.min(opts.capHeight != null ? opts.capHeight : 8, height * 0.24);
        const shoulder = height - capHeight;
        const inset = Math.min(
            opts.inset != null ? opts.inset : 5,
            rect.w * 0.28,
            rect.h * 0.28
        );
        const baseHeight = Math.min(opts.baseHeight != null ? opts.baseHeight : 14, shoulder * 0.35);

        const sides = [
            { a: [x1, z0], b: [x0, z0], insetA: [x1 - inset, z0 + inset], insetB: [x0 + inset, z0 + inset] },
            { a: [x0, z1], b: [x1, z1], insetA: [x0 + inset, z1 - inset], insetB: [x1 - inset, z1 - inset] },
            { a: [x0, z0], b: [x0, z1], insetA: [x0 + inset, z0 + inset], insetB: [x0 + inset, z1 - inset] },
            { a: [x1, z1], b: [x1, z0], insetA: [x1 - inset, z1 - inset], insetB: [x1 - inset, z0 + inset] }
        ];

        for (let i = 0; i < sides.length; i++) {
            const side = sides[i];
            const ax = side.a[0];
            const az = side.a[1];
            const bx = side.b[0];
            const bz = side.b[1];

            builder.addQuad(
                [ax, 0, az], [bx, 0, bz], [bx, baseHeight, bz], [ax, baseHeight, az],
                palette.baseDark, palette.baseDark, palette.base, palette.base
            );
            if (shoulder > baseHeight) {
                builder.addQuad(
                    [ax, baseHeight, az], [bx, baseHeight, bz], [bx, shoulder, bz], [ax, shoulder, az],
                    palette.bodyLow, palette.bodyLow, palette.bodyHigh, palette.bodyHigh
                );
            }
            builder.addQuad(
                [ax, shoulder, az], [bx, shoulder, bz],
                [side.insetB[0], height, side.insetB[1]], [side.insetA[0], height, side.insetA[1]],
                palette.bodyHigh, palette.bodyHigh, palette.capTop, palette.capTop
            );
        }

        builder.addQuad(
            [x0 + inset, height, z0 + inset],
            [x0 + inset, height, z1 - inset],
            [x1 - inset, height, z1 - inset],
            [x1 - inset, height, z0 + inset],
            palette.capTop, palette.capTop, palette.capTop, palette.capTop
        );
    }

    function appendHedgeLumps(THREE, builder, run, height, palette, rng) {
        const horizontal = run.w >= run.h;
        const length = Math.max(run.w, run.h);
        const count = clamp(Math.round(length / 95), 1, 4);
        for (let i = 0; i < count; i++) {
            const radius = 9 + rng() * 6;
            const geometry = new THREE.IcosahedronGeometry(radius, 0);
            geometry.scale(1.12, 0.82, 1.12);
            let px;
            let pz;
            if (horizontal) {
                px = run.x + ((i + 0.5) / count) * run.w + (rng() - 0.5) * run.w * 0.16;
                pz = run.y + run.h / 2 + (rng() - 0.5) * run.h * 0.22;
            } else {
                px = run.x + run.w / 2 + (rng() - 0.5) * run.w * 0.22;
                pz = run.y + ((i + 0.5) / count) * run.h + (rng() - 0.5) * run.h * 0.16;
            }
            geometry.translate(px, height + radius * 0.22, pz);
            const color = palette.lump.clone().offsetHSL(
                (rng() - 0.5) * 0.02,
                (rng() - 0.5) * 0.06,
                (rng() - 0.5) * 0.05
            );
            builder.addGeometry(geometry, () => color);
            geometry.dispose();
        }
    }

    function appendMossTuft(THREE, builder, run, height, palette, rng) {
        const count = Math.max(run.w, run.h) > 120 ? 2 : 1;
        for (let i = 0; i < count; i++) {
            const radius = 5 + rng() * 4;
            const geometry = new THREE.IcosahedronGeometry(radius, 0);
            geometry.scale(1.25, 0.55, 1.25);
            const px = run.x + (0.15 + rng() * 0.7) * run.w;
            const pz = run.y + (0.15 + rng() * 0.7) * run.h;
            geometry.translate(px, height + radius * 0.08, pz);
            const color = palette.moss.clone().offsetHSL(
                (rng() - 0.5) * 0.02,
                (rng() - 0.5) * 0.08,
                (rng() - 0.5) * 0.06
            );
            builder.addGeometry(geometry, () => color);
            geometry.dispose();
        }
    }

    function appendTopMossMounds(THREE, builder, run, height, palette, rng) {
        if (run.w < 70 || run.h < 70) return;
        const count = 2 + Math.floor(rng() * 3);
        for (let i = 0; i < count; i++) {
            const radius = 12 + rng() * 11;
            const margin = radius * 0.85 + 3;
            if (run.w <= margin * 2 || run.h <= margin * 2) continue;
            const px = run.x + margin + rng() * (run.w - margin * 2);
            const pz = run.y + margin + rng() * (run.h - margin * 2);
            const geometry = new THREE.IcosahedronGeometry(radius, 0);
            geometry.scale(1.18, 0.26, 1.18);
            geometry.rotateY(rng() * Math.PI * 2);
            geometry.translate(px, height + radius * 0.06, pz);
            const color = palette.capTop.clone().lerp(palette.moss, rng() * 0.7).offsetHSL(
                (rng() - 0.5) * 0.02,
                (rng() - 0.5) * 0.08,
                (rng() - 0.5) * 0.05
            );
            builder.addGeometry(geometry, () => color);
            geometry.dispose();
        }
    }

    function buildBarrierGeometry(THREE, plan) {
        const builder = new MeshBuilder(THREE);
        plan.barrierRuns.forEach((run) => {
            const rng = makeRng(run.seed);
            const palette = makeBarrierPalette(THREE, run.family, rng);
            if (run.family === 'hedge-ribbon') {
                appendPrism(builder, run, run.height, palette, { capHeight: 14, inset: 8, baseHeight: 12 });
                appendHedgeLumps(THREE, builder, run, run.height, palette, rng);
            } else {
                appendPrism(builder, run, run.height, palette, { capHeight: 9, inset: 5, baseHeight: 14 });
                if (run.kind === 'block') {
                    appendTopMossMounds(THREE, builder, run, run.height, palette, rng);
                }
                if (rng() < 0.6) appendMossTuft(THREE, builder, run, run.height, palette, rng);
            }
        });
        return builder;
    }

    function appendFoliageBlob(THREE, builder, rng, x, y, z, radius, color) {
        const geometry = new THREE.IcosahedronGeometry(radius, 1);
        geometry.scale(1.06, 0.82, 1.06);
        geometry.rotateY(rng() * Math.PI * 2);
        geometry.translate(x, y, z);
        builder.addGeometry(geometry, () => color);
        geometry.dispose();
    }

    function buildLandmarkGeometry(THREE, plan) {
        const builder = new MeshBuilder(THREE);
        plan.landmarks.forEach((landmark) => {
            const rng = makeRng(landmark.seed);
            const support = landmark.support;
            const moundHeight = landmark.baseHeight + 4;
            const moundPalette = makeBarrierPalette(THREE, 'mossy-masonry', rng);

            // The buried plinth covers the reserved cell from the ground up and
            // is the only part of a landmark subject to the footprint rule.
            appendPrism(builder, support, moundHeight, moundPalette, {
                capHeight: 4,
                inset: 3,
                baseHeight: 8
            });

            const trunkTop = moundHeight + 98 + Math.floor(rng() * 36);
            const trunkGeometry = new THREE.CylinderGeometry(5.4, 9.4, trunkTop - moundHeight, 6, 3, false);
            trunkGeometry.translate(landmark.x, (moundHeight + trunkTop) / 2, landmark.y);
            const barkLow = new THREE.Color(0x2f2217);
            const barkHigh = new THREE.Color(0x503822);
            builder.addGeometry(trunkGeometry, (x, y) => {
                return barkLow.clone().lerp(barkHigh, clamp((y - moundHeight) / (trunkTop - moundHeight), 0, 1));
            });
            trunkGeometry.dispose();

            const blobCount = 5 + (rng() > 0.45 ? 1 : 0);
            const centerColor = varyColor(THREE, CANOPY_COLORS[1], rng, 0.025, 0.08, 0.06);
            appendFoliageBlob(
                THREE, builder, rng,
                landmark.x, trunkTop + 24, landmark.y,
                40 + rng() * 8, centerColor
            );
            for (let i = 0; i < blobCount; i++) {
                const angle = (i / blobCount) * Math.PI * 2 + rng() * 0.5;
                const distance = 30 + rng() * 28;
                const bx = landmark.x + Math.cos(angle) * distance;
                const bz = landmark.y + Math.sin(angle) * distance;
                const by = trunkTop + 1 + rng() * 34;
                const br = 26 + rng() * 13;
                const color = varyColor(
                    THREE,
                    CANOPY_COLORS[Math.floor(rng() * CANOPY_COLORS.length)],
                    rng, 0.03, 0.08, 0.07
                );
                appendFoliageBlob(THREE, builder, rng, bx, by, bz, br, color);
            }
        });
        return builder;
    }

    // ---------------------------------------------------------------------
    // Ground
    // ---------------------------------------------------------------------

    function drawWrappedCircle(ctx, x, y, radius, width, height, color, alpha) {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = color;
        for (let ox = -width; ox <= width; ox += width) {
            for (let oy = -height; oy <= height; oy += height) {
                if (x + ox + radius < 0 || x + ox - radius > width) continue;
                if (y + oy + radius < 0 || y + oy - radius > height) continue;
                ctx.beginPath();
                ctx.arc(x + ox, y + oy, radius, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.restore();
    }

    function makeGroundTexture(THREE, plan) {
        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const rng = makeRng((plan.seed ^ 0x51f15e) >>> 0);
        ctx.fillStyle = '#4a6531';
        ctx.fillRect(0, 0, size, size);

        const patchColors = ['#3e562a', '#5b7643', '#466030', '#687f4b', '#394e25'];
        for (let i = 0; i < 30; i++) {
            drawWrappedCircle(
                ctx, rng() * size, rng() * size, 12 + rng() * 38, size, size,
                patchColors[Math.floor(rng() * patchColors.length)], 0.07 + rng() * 0.07
            );
        }

        const speckColors = ['#37502a', '#64804e', '#a29768', '#768755'];
        for (let i = 0; i < 620; i++) {
            ctx.save();
            ctx.globalAlpha = 0.16 + rng() * 0.26;
            ctx.fillStyle = speckColors[Math.floor(rng() * speckColors.length)];
            const x = Math.floor(rng() * size);
            const y = Math.floor(rng() * size);
            const length = 1 + Math.floor(rng() * 3);
            if (rng() > 0.45) ctx.fillRect(x, y, length, 1);
            else ctx.fillRect(x, y, 1, length);
            ctx.restore();
        }

        // A few pale clover blossoms, kept tiny so they read as ground detail
        // rather than pickups.
        for (let i = 0; i < 22; i++) {
            drawWrappedCircle(ctx, rng() * size, rng() * size, 1 + rng() * 0.9, size, size, '#ece4ae', 0.55);
        }

        const texture = new THREE.CanvasTexture(canvas);
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 2;
        return texture;
    }

    function buildGround(THREE, plan) {
        const { width, height } = plan.world;
        const geometry = new THREE.PlaneGeometry(width, height, 28, 28);
        geometry.rotateX(-Math.PI / 2);
        geometry.translate(width / 2, 0, height / 2);

        const position = geometry.attributes.position;
        const colors = [];
        for (let i = 0; i < position.count; i++) {
            const x = position.getX(i) / width;
            const z = position.getZ(i) / height;
            const value = clamp(
                0.92 + 0.05 * Math.sin(x * 9.5 + z * 4.1) + 0.035 * Math.sin(z * 12.7 - x * 2.9) +
                0.025 * Math.cos((x + z) * 17.3),
                0.8, 1.0
            );
            colors.push(value * 1.02, value, value * 0.94);
        }
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();

        const texture = makeGroundTexture(THREE, plan);
        if (texture) {
            texture.repeat.set(width / TILE_WORLD_SIZE, height / TILE_WORLD_SIZE);
        }
        const material = new THREE.MeshLambertMaterial({
            map: texture || null,
            vertexColors: true,
            dithering: true
        });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = 'environment-ground';
        return { mesh, triangles: geometry.index ? geometry.index.count / 3 : position.count / 3, texture };
    }

    // ---------------------------------------------------------------------
    // Horizon
    // ---------------------------------------------------------------------

    function periodicSilhouette(ctx, width, stopY, baseY, terms) {
        ctx.beginPath();
        ctx.moveTo(0, stopY);
        for (let x = 0; x <= width; x += 2) {
            let y = baseY;
            for (let i = 0; i < terms.length; i++) {
                const term = terms[i];
                y += term.amp * Math.sin((Math.PI * 2 * term.cycles * x) / width + term.phase);
            }
            ctx.lineTo(x, y);
        }
        ctx.lineTo(width, stopY);
        ctx.closePath();
        ctx.fill();
    }

    function wrappedFeature(ctx, width, x, draw) {
        draw(x - width);
        draw(x);
        draw(x + width);
    }

    function makeHorizonTexture(THREE, plan) {
        const width = 1024;
        const height = 256;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const atmosphere = plan.atmosphere || {};
        const skyTop = cssHex(atmosphere.background != null ? atmosphere.background : 0xacd4c3);
        const gradient = ctx.createLinearGradient(0, 0, 0, height);
        gradient.addColorStop(0, skyTop);
        gradient.addColorStop(0.38, '#9cc8b9');
        gradient.addColorStop(0.52, '#bfdbcb');
        gradient.addColorStop(0.585, '#c5dcc2');
        gradient.addColorStop(0.64, '#9bb894');
        gradient.addColorStop(0.78, '#5c7e66');
        gradient.addColorStop(1, '#385a4a');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, width, height);

        const rng = makeRng((plan.seed ^ 0x2f6e2b1) >>> 0);

        // Warm low sun glow and a few long, quiet cloud bands.
        const glowX = 310;
        const glowY = 46;
        const glow = ctx.createRadialGradient(glowX, glowY, 4, glowX, glowY, 170);
        glow.addColorStop(0, 'rgba(255, 246, 205, 0.35)');
        glow.addColorStop(0.45, 'rgba(255, 244, 196, 0.14)');
        glow.addColorStop(1, 'rgba(255, 246, 205, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(glowX - 180, glowY - 180, 360, 380);

        for (let i = 0; i < 7; i++) {
            const cx = rng() * width;
            const cy = 36 + rng() * 58;
            const rx = 46 + rng() * 88;
            const ry = 4 + rng() * 7;
            const alpha = 0.08 + rng() * 0.06;
            wrappedFeature(ctx, width, cx, (offsetX) => {
                ctx.save();
                ctx.globalAlpha = alpha;
                ctx.fillStyle = '#f4f7e8';
                ctx.beginPath();
                ctx.ellipse(offsetX, cy, rx, ry, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            });
        }

        // Far, hazy canopy line.
        ctx.fillStyle = 'rgba(116, 150, 126, 0.8)';
        periodicSilhouette(ctx, width, height, 142, [
            { amp: 5, cycles: 5, phase: 0.4 },
            { amp: 3, cycles: 13, phase: 1.3 },
            { amp: 1.5, cycles: 29, phase: 0.8 }
        ]);

        // Distant broken aqueduct silhouettes, small enough to stay scenery.
        const ruinColor = 'rgba(100, 134, 116, 0.92)';
        function drawColumn(x) {
            wrappedFeature(ctx, width, x, (offsetX) => {
                ctx.fillStyle = ruinColor;
                ctx.fillRect(offsetX, 125, 8, 60);
                ctx.fillRect(offsetX - 3, 120, 14, 6);
                ctx.fillRect(offsetX - 2, 155, 12, 4);
            });
        }
        function drawBrokenAqueduct(cx) {
            const columns = [cx - 38, cx - 4, cx + 38];
            columns.forEach(drawColumn);
            wrappedFeature(ctx, width, cx, (offsetX) => {
                ctx.fillStyle = ruinColor;
                // Two incomplete arch spans; the breaks read as ruins.
                ctx.beginPath();
                ctx.moveTo(offsetX - 31, 131);
                ctx.quadraticCurveTo(offsetX - 22, 112, offsetX - 10, 124);
                ctx.lineTo(offsetX - 10, 132);
                ctx.quadraticCurveTo(offsetX - 20, 121, offsetX - 31, 135);
                ctx.closePath();
                ctx.fill();
                ctx.fillRect(offsetX + 2, 126, 32, 6);
                ctx.fillRect(offsetX + 31, 128, 14, 5);
            });
        }
        drawBrokenAqueduct(200);
        drawBrokenAqueduct(744);

        // Mid canopy, which hides the bases of the ruins.
        ctx.fillStyle = 'rgba(84, 122, 96, 0.93)';
        periodicSilhouette(ctx, width, height, 155, [
            { amp: 5, cycles: 6, phase: 1.2 },
            { amp: 3, cycles: 15, phase: 0.2 },
            { amp: 1.5, cycles: 31, phase: 2.1 }
        ]);

        // Rounded crowns along the mid line, wrapped around the texture seam.
        for (let i = 0; i < 70; i++) {
            const x = rng() * width;
            const y = 152 + rng() * 5;
            const radius = 4 + rng() * 7;
            wrappedFeature(ctx, width, x, (offsetX) => {
                ctx.fillStyle = i % 3 === 0 ? 'rgba(92, 131, 103, 0.94)' : 'rgba(78, 116, 90, 0.94)';
                ctx.beginPath();
                ctx.arc(offsetX, y, radius, 0, Math.PI * 2);
                ctx.fill();
            });
        }

        // Nearer treeline.
        ctx.fillStyle = 'rgba(56, 94, 75, 0.97)';
        periodicSilhouette(ctx, width, height, 164, [
            { amp: 4.5, cycles: 4, phase: 0.6 },
            { amp: 3, cycles: 10, phase: 1.9 },
            { amp: 1.5, cycles: 24, phase: 0.1 }
        ]);

        for (let i = 0; i < 44; i++) {
            const x = rng() * width;
            const y = 162 + rng() * 6;
            const radius = 5 + rng() * 8;
            wrappedFeature(ctx, width, x, (offsetX) => {
                ctx.fillStyle = i % 2 === 0 ? 'rgba(49, 86, 68, 0.98)' : 'rgba(62, 101, 80, 0.98)';
                ctx.beginPath();
                ctx.arc(offsetX, y, radius, 0, Math.PI * 2);
                ctx.fill();
            });
        }

        // Ground haze so the bottom edge melts into the scene fog.
        const haze = ctx.createLinearGradient(0, 168, 0, height);
        haze.addColorStop(0, 'rgba(45, 76, 61, 0)');
        haze.addColorStop(0.45, 'rgba(45, 76, 61, 0.85)');
        haze.addColorStop(1, 'rgba(45, 76, 61, 0.98)');
        ctx.fillStyle = haze;
        ctx.fillRect(0, 168, width, height - 168);

        const texture = new THREE.CanvasTexture(canvas);
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.ClampToEdgeWrapping;
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 2;
        return texture;
    }

    function buildHorizon(THREE, plan) {
        const geometry = new THREE.CylinderGeometry(HORIZON_RADIUS, HORIZON_RADIUS, HORIZON_HEIGHT, 48, 1, true);
        const texture = makeHorizonTexture(THREE, plan);
        const material = new THREE.MeshBasicMaterial({
            map: texture || null,
            color: texture ? 0xffffff : ((plan.atmosphere && plan.atmosphere.background) || 0xb9ddca),
            side: THREE.BackSide,
            fog: false,
            depthWrite: false,
            depthTest: false,
            toneMapped: false
        });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = 'environment-horizon';
        mesh.position.set(plan.world.width / 2, HORIZON_CENTER_Y, plan.world.height / 2);
        mesh.renderOrder = -100;
        mesh.frustumCulled = false;
        mesh.userData.horizonRadius = HORIZON_RADIUS;
        return {
            mesh,
            texture,
            triangles: geometry.index ? geometry.index.count / 3 : geometry.attributes.position.count / 3
        };
    }

    // ---------------------------------------------------------------------
    // Ambient motes
    // ---------------------------------------------------------------------

    function makeAmbientTexture(THREE) {
        const canvas = document.createElement('canvas');
        canvas.width = 32;
        canvas.height = 32;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        const gradient = ctx.createRadialGradient(16, 16, 0, 16, 16, 15);
        gradient.addColorStop(0, 'rgba(255, 250, 205, 1)');
        gradient.addColorStop(0.35, 'rgba(250, 238, 165, 0.9)');
        gradient.addColorStop(1, 'rgba(246, 228, 142, 0)');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, 32, 32);
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        return texture;
    }

    function buildAmbient(THREE, plan) {
        const rng = makeRng((plan.seed ^ 0x1eafc0de) >>> 0);
        const baseX = new Float32Array(AMBIENT_COUNT);
        const baseZ = new Float32Array(AMBIENT_COUNT);
        const baseY = new Float32Array(AMBIENT_COUNT);
        const phase = new Float32Array(AMBIENT_COUNT);
        const positions = new Float32Array(AMBIENT_COUNT * 3);
        for (let i = 0; i < AMBIENT_COUNT; i++) {
            baseX[i] = rng() * AMBIENT_SPAN_X;
            baseZ[i] = rng() * AMBIENT_SPAN_Z;
            baseY[i] = 24 + rng() * 225;
            phase[i] = rng() * Math.PI * 2;
            positions[i * 3] = 0;
            positions[i * 3 + 1] = baseY[i];
            positions[i * 3 + 2] = 0;
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

        const texture = makeAmbientTexture(THREE);
        const material = new THREE.PointsMaterial({
            map: texture || null,
            color: 0xf6ecac,
            size: 2.6,
            sizeAttenuation: true,
            transparent: true,
            opacity: 0.72,
            depthWrite: false,
            alphaTest: 0.03,
            fog: false,
            toneMapped: false
        });
        const points = new THREE.Points(geometry, material);
        points.name = 'environment-ambient';
        points.frustumCulled = false;
        points.renderOrder = 5;
        points.userData.ambient = {
            count: AMBIENT_COUNT,
            baseX,
            baseZ,
            baseY,
            phase,
            spanX: AMBIENT_SPAN_X,
            spanZ: AMBIENT_SPAN_Z,
            texture
        };
        return points;
    }

    // ---------------------------------------------------------------------
    // Entry point
    // ---------------------------------------------------------------------

    function build(THREE, plan, webgl) {
        const root = new THREE.Group();
        root.name = 'environment';
        const materials = new Set();
        const textures = new Set();
        const vertexMaterial = new THREE.MeshLambertMaterial({
            vertexColors: true,
            flatShading: true
        });
        materials.add(vertexMaterial);

        let barrierTriangles = 0;
        let landmarkTriangles = 0;

        const barrierBuilder = buildBarrierGeometry(THREE, plan);
        if (barrierBuilder.triangleCount() > 0) {
            barrierTriangles = barrierBuilder.triangleCount();
            const mesh = new THREE.Mesh(barrierBuilder.toGeometry(), vertexMaterial);
            mesh.name = 'environment-barriers';
            root.add(mesh);
        }

        const landmarkBuilder = buildLandmarkGeometry(THREE, plan);
        if (landmarkBuilder.triangleCount() > 0) {
            landmarkTriangles = landmarkBuilder.triangleCount();
            const mesh = new THREE.Mesh(landmarkBuilder.toGeometry(), vertexMaterial);
            mesh.name = 'environment-landmarks';
            root.add(mesh);
        }

        if (barrierBuilder.triangleCount() === 0 && landmarkBuilder.triangleCount() === 0) {
            materials.delete(vertexMaterial);
            vertexMaterial.dispose();
        }

        const ground = buildGround(THREE, plan);
        materials.add(ground.mesh.material);
        if (ground.texture) textures.add(ground.texture);
        if (webgl && ground.texture) {
            const maxAnisotropy = webgl.capabilities && webgl.capabilities.getMaxAnisotropy
                ? webgl.capabilities.getMaxAnisotropy()
                : 1;
            ground.texture.anisotropy = Math.min(4, Math.max(1, maxAnisotropy));
        }
        root.add(ground.mesh);

        const horizon = buildHorizon(THREE, plan);
        materials.add(horizon.mesh.material);
        if (horizon.texture) textures.add(horizon.texture);
        root.add(horizon.mesh);

        let ambient = null;
        if (plan.ambientId === 'leaf-motes') {
            ambient = buildAmbient(THREE, plan);
            materials.add(ambient.material);
            if (ambient.material.map) textures.add(ambient.material.map);
            root.add(ambient);
        }

        const stats = {
            biomeId: plan.biomeId,
            seed: plan.seed,
            barrierRuns: plan.barrierRuns.length,
            barrierTriangles,
            landmarks: plan.landmarks.length,
            landmarkTriangles,
            groundTriangles: ground.triangles,
            horizonTriangles: horizon.triangles,
            ambientPoints: ambient ? AMBIENT_COUNT : 0,
            environmentTriangles: barrierTriangles + landmarkTriangles + ground.triangles + horizon.triangles,
            meshCount: root.children.length,
            materialCount: materials.size,
            textureCount: textures.size
        };

        return { root, horizon: horizon.mesh, ambient, stats };
    }

    const EnvironmentGeometry = {
        build,
        HORIZON_RADIUS,
        HORIZON_HEIGHT,
        HORIZON_CENTER_Y,
        AMBIENT_SPAN_X,
        AMBIENT_SPAN_Z
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = EnvironmentGeometry;
    } else {
        window.EnvironmentGeometry = EnvironmentGeometry;
    }
})();
