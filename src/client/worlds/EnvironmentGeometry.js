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
        },
        'sandstone-cliff': {
            baseDark: 0x1d120d,
            base: 0x322017,
            bodyLow: 0x4f2e20,
            bodyHigh: 0x6e4027,
            cap: 0x824d2f,
            capTop: 0x995e38,
            moss: 0x6a402c,
            accent: 0x8b5938
        },
        'sunbrick-ruin': {
            baseDark: 0x231612,
            base: 0x3a2119,
            bodyLow: 0x573026,
            bodyHigh: 0x744334,
            cap: 0x8e593d,
            capTop: 0xa36f49,
            moss: 0x633c2d,
            accent: 0x276b6b
        },
        'frosted-masonry': {
            baseDark: 0x18222c,
            base: 0x25323e,
            bodyLow: 0x384a5a,
            bodyHigh: 0x51687a,
            cap: 0x7a92a4,
            capTop: 0x99b0c1,
            moss: 0x5c7484,
            ice: 0xbfdbe8,
            snow: 0xc6d9e4,
            accent: 0x8db8cf
        },
        'ice-crystal': {
            baseDark: 0x142632,
            base: 0x213a49,
            bodyLow: 0x345e75,
            bodyHigh: 0x4f8197,
            cap: 0x6da6b9,
            capTop: 0x95c8d5,
            moss: 0x5b8fa2,
            ice: 0xccedf4,
            snow: 0xd2e7ee,
            accent: 0x8ad4e0
        },
        'grassy-hill': {
            baseDark: 0x0c1308,
            base: 0x151f0f,
            bodyLow: 0x1f2d17,
            bodyHigh: 0x2b3d1f,
            cap: 0x2d431e,
            capTop: 0x3a5326,
            moss: 0x253819,
            rockLow: 0x383733,
            rockHigh: 0x52514a,
            rockTop: 0x66635b,
            flowerWhite: 0xe8dfa6,
            flowerGold: 0xedd05e
        },
        'limestone-cliff': {
            baseDark: 0x1b1917,
            base: 0x292622,
            bodyLow: 0x4d4a44,
            bodyHigh: 0x69655d,
            cap: 0x2d431e,
            capTop: 0x3a5326,
            moss: 0x26391a,
            rockLow: 0x56534d,
            rockHigh: 0x4b4843,
            rockTop: 0x44413c,
            flowerWhite: 0xe8dfa6,
            flowerGold: 0xedd05e
        },
        'city-brick': {
            baseDark: 0x1c1714,
            base: 0x2c2420,
            bodyLow: 0x5c4133,
            bodyHigh: 0x7d5a45,
            cap: 0x3a302a,
            capTop: 0x4c3e34,
            moss: 0x5a4a3a,
            mortar: 0xb49a7e,
            window: 0x24313e,
            windowLit: 0xf0c46a,
            trim: 0xd8c6a8
        },
        'city-glass': {
            baseDark: 0x121a20,
            base: 0x1c2832,
            bodyLow: 0x3b5b6b,
            bodyHigh: 0x5d8497,
            cap: 0x2a3842,
            capTop: 0x3a4b56,
            moss: 0x456472,
            frame: 0xa9b7bf,
            window: 0x244552,
            windowLit: 0xffd88a,
            trim: 0xdfe8ec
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

    /** Simple coloured box used by the sandstone strata, ruin crests and sun arch. */
    function appendSlab(builder, x0, x1, y0, y1, z0, z1, lowColor, highColor, topColor) {
        const sides = [
            [x1, z0, x0, z0],
            [x0, z1, x1, z1],
            [x0, z0, x0, z1],
            [x1, z1, x1, z0]
        ];
        for (let i = 0; i < sides.length; i++) {
            const side = sides[i];
            builder.addQuad(
                [side[0], y0, side[1]], [side[2], y0, side[3]],
                [side[2], y1, side[3]], [side[0], y1, side[1]],
                lowColor, lowColor, highColor, highColor
            );
        }
        builder.addQuad(
            [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0],
            topColor, topColor, topColor, topColor
        );
    }

    function appendCanyonRockChips(THREE, builder, run, height, palette, rng, inset, count) {
        const maxRadius = Math.max(0, Math.min(run.w - inset * 2, run.h - inset * 2) * 0.18);
        if (maxRadius < 3) return;
        for (let i = 0; i < count; i++) {
            const radius = Math.min(maxRadius, 4.5 + rng() * 4);
            const margin = radius * 0.75 + 1.5;
            if (run.w < (inset + margin) * 2 || run.h < (inset + margin) * 2) continue;
            const px = run.x + inset + margin + rng() * (run.w - (inset + margin) * 2);
            const pz = run.y + inset + margin + rng() * (run.h - (inset + margin) * 2);
            const geometry = new THREE.IcosahedronGeometry(radius, 0);
            geometry.scale(1.12, 0.52, 1.12);
            geometry.rotateY(rng() * Math.PI * 2);
            geometry.translate(px, height + radius * 0.08, pz);
            const color = palette.moss.clone().offsetHSL(
                (rng() - 0.5) * 0.015,
                (rng() - 0.5) * 0.05,
                (rng() - 0.5) * 0.04
            );
            builder.addGeometry(geometry, () => color);
            geometry.dispose();
        }
    }

    /**
     * Sandstone cliff: a tall eroded prisms body with two inset strata slabs
     * stepping inward at the top. The stepped skyline is what separates it
     * from Verdant Ruins' small mossy cap.
     */
    function appendTerracedCliff(THREE, builder, run, palette, rng) {
        appendPrism(builder, run, run.height, palette, { capHeight: 6, inset: 3, baseHeight: 16 });
        let y = run.height;
        let insetX = clamp(Math.min(run.w, run.h) * 0.14, 2.5, 8);
        let insetZ = insetX;
        const canTakeTwoLayers = run.w - insetX * 2 > 12 && run.h - insetZ * 2 > 12;
        const layerCount = canTakeTwoLayers && (run.kind === 'block' || rng() < 0.55) ? 2 : 1;
        let topInsetX = insetX;
        let topInsetZ = insetZ;
        for (let layer = 0; layer < layerCount; layer++) {
            if (layer > 0) {
                insetX += clamp(run.w * 0.11, 2, 6);
                insetZ += clamp(run.h * 0.11, 2, 6);
            }
            const x0 = run.x + insetX;
            const x1 = run.x + run.w - insetX;
            const z0 = run.y + insetZ;
            const z1 = run.y + run.h - insetZ;
            if (x1 - x0 < 6 || z1 - z0 < 6) break;
            const slabHeight = (layer === 0 ? 6 : 4) + rng() * 6;
            const low = palette.cap.clone().offsetHSL((rng() - 0.5) * 0.01, -0.02, -0.02 + layer * 0.015);
            const high = palette.capTop.clone().offsetHSL((rng() - 0.5) * 0.012, -0.01, -0.01 + layer * 0.02);
            const top = palette.capTop.clone().offsetHSL((rng() - 0.5) * 0.01, -0.02, 0.04 + layer * 0.025);
            appendSlab(builder, x0, x1, y, y + slabHeight, z0, z1, low, high, top);
            y += slabHeight;
            topInsetX = insetX;
            topInsetZ = insetZ;
        }
        appendCanyonRockChips(
            THREE, builder, run, y, palette, rng,
            Math.max(topInsetX, topInsetZ) + 2,
            run.kind === 'block' ? 2 : 1
        );
    }

    /**
     * Sunbrick ruin: a warm, flatter wall with sand-blasted crenellation blocks.
     * A single teal-glazed cap tile per run hints at the old canyon kingdom.
     */
    function appendRuinCrest(THREE, builder, run, palette, rng) {
        const horizontal = run.w >= run.h;
        const length = Math.max(run.w, run.h);
        const count = run.kind === 'block' ? 2 : clamp(Math.round(length / 150), 1, 3);
        for (let i = 0; i < count; i++) {
            const blockW = Math.min(horizontal ? 9 + rng() * 9 : 6 + rng() * 4, Math.max(4, run.w - 12));
            const blockD = Math.min(horizontal ? 6 + rng() * 4 : 9 + rng() * 9, Math.max(4, run.h - 12));
            const acrossX = run.x + (run.w - blockW) / 2 + (rng() - 0.5) * Math.max(0, run.w - blockW - 10);
            const acrossZ = run.y + (run.h - blockD) / 2 + (rng() - 0.5) * Math.max(0, run.h - blockD - 10);
            const blockCenter = horizontal
                ? run.x + clamp((i + 0.5) / count + (rng() - 0.5) * 0.1, 0.12, 0.88) * run.w
                : run.y + clamp((i + 0.5) / count + (rng() - 0.5) * 0.1, 0.12, 0.88) * run.h;
            const x0 = horizontal ? clamp(blockCenter - blockW / 2, run.x + 6, run.x + run.w - blockW - 6) : acrossX;
            const z0 = horizontal ? acrossZ : clamp(blockCenter - blockD / 2, run.y + 6, run.y + run.h - blockD - 6);
            const blockHeight = 5 + rng() * 8;
            const glazed = i === count - 1 && rng() < 0.65;
            const low = palette.cap.clone().offsetHSL((rng() - 0.5) * 0.012, -0.02, -0.01);
            const high = palette.capTop.clone().offsetHSL((rng() - 0.5) * 0.012, -0.01, 0.0);
            const top = glazed
                ? palette.accent.clone().offsetHSL(0, -0.04, 0.02)
                : palette.capTop.clone().offsetHSL((rng() - 0.5) * 0.01, -0.02, 0.04);
            appendSlab(builder, x0, x0 + blockW, run.height, run.height + blockHeight, z0, z0 + blockD, low, high, top);
        }
    }

    function appendSnowMounds(THREE, builder, run, height, palette, rng, inset, count) {
        const maxRadius = Math.max(0, Math.min(run.w - inset * 2, run.h - inset * 2) * 0.3);
        if (maxRadius < 3) return;
        for (let i = 0; i < count; i++) {
            const radius = Math.min(maxRadius, 6 + rng() * 8);
            const margin = radius * 0.55;
            const spanX = run.w - inset * 2 - margin * 2;
            const spanZ = run.h - inset * 2 - margin * 2;
            if (spanX <= 0 || spanZ <= 0) continue;
            const px = run.x + inset + margin + rng() * spanX;
            const pz = run.y + inset + margin + rng() * spanZ;
            const geometry = new THREE.IcosahedronGeometry(radius, 0);
            geometry.scale(1.45, 0.3, 1.45);
            geometry.rotateY(rng() * Math.PI * 2);
            geometry.translate(px, height + radius * 0.04, pz);
            const color = palette.snow.clone().offsetHSL(
                (rng() - 0.5) * 0.015,
                (rng() - 0.5) * 0.03,
                (rng() - 0.5) * 0.025
            );
            builder.addGeometry(geometry, () => color);
            geometry.dispose();
        }
    }

    function appendIcicles(THREE, builder, run, palette, rng) {
        const attachY = run.height - 4;
        const edges = [
            { fixedZ: run.y - 0.25, start: run.x + 4, end: run.x + run.w - 4 },
            { fixedZ: run.y + run.h + 0.25, start: run.x + 4, end: run.x + run.w - 4 },
            { fixedX: run.x - 0.25, start: run.y + 4, end: run.y + run.h - 4 },
            { fixedX: run.x + run.w + 0.25, start: run.y + 4, end: run.y + run.h - 4 }
        ];
        edges.forEach((edge) => {
            const span = edge.end - edge.start;
            if (span <= 0) return;
            const count = clamp(Math.round(span / 130), 0, 2);
            if (!count) return;
            for (let i = 0; i < count; i++) {
                const along = edge.start + clamp((i + 0.5) / count + (rng() - 0.5) * 0.18, 0.05, 0.95) * span;
                const height = 6 + rng() * 12;
                const radius = 1.2 + rng() * 1.2;
                const geometry = new THREE.ConeGeometry(radius, height, 5, 1, true);
                geometry.rotateZ(Math.PI);
                if (edge.fixedZ != null) geometry.translate(along, attachY - height / 2, edge.fixedZ);
                else geometry.translate(edge.fixedX, attachY - height / 2, along);
                const color = palette.ice.clone().offsetHSL(
                    (rng() - 0.5) * 0.015,
                    (rng() - 0.5) * 0.04,
                    (rng() - 0.5) * 0.04
                );
                builder.addGeometry(geometry, () => color);
                geometry.dispose();
            }
        });
    }

    /**
     * A faceted ice shard: a hexagonal shaft capped by a pointed crystal tip.
     * Rotating before translation lets clusters lean outward from the wall.
     */
    function appendCrystalShard(THREE, builder, x, baseY, z, radius, height, tiltX, tiltZ, palette, rng, simple) {
        const sides = 5 + Math.floor(rng() * 2);
        const low = palette.cap.clone().lerp(palette.bodyHigh, 0.25 + rng() * 0.25);
        const high = palette.ice.clone().lerp(palette.capTop, rng() * 0.25);
        const colorFor = (px, py) => {
            return low.clone().lerp(high, clamp((py - baseY) / height, 0, 1));
        };
        if (simple) {
            // Barrier crystals use a single open cone so busy maps stay inside
            // the environment triangle budget. The capped shaft is for landmarks.
            const cone = new THREE.ConeGeometry(radius, height, sides, 1, true);
            cone.translate(0, height / 2, 0);
            cone.rotateZ(tiltZ);
            cone.rotateX(tiltX);
            cone.translate(x, baseY, z);
            builder.addGeometry(cone, colorFor);
            cone.dispose();
            return;
        }
        const shaftHeight = height * (0.6 + rng() * 0.1);
        const tipHeight = height - shaftHeight;
        const shaft = new THREE.CylinderGeometry(radius * 0.72, radius, shaftHeight, sides, 1, false);
        shaft.translate(0, shaftHeight / 2, 0);
        const tip = new THREE.ConeGeometry(radius * 0.72, tipHeight, sides, 1, false);
        tip.translate(0, shaftHeight + tipHeight / 2, 0);
        [shaft, tip].forEach((geometry) => {
            geometry.rotateZ(tiltZ);
            geometry.rotateX(tiltX);
            geometry.translate(x, baseY, z);
            builder.addGeometry(geometry, colorFor);
            geometry.dispose();
        });
    }

    function appendIceCrystalCluster(THREE, builder, run, palette, rng) {
        const horizontal = run.w >= run.h;
        const long = Math.max(run.w, run.h);
        if (Math.min(run.w, run.h) < 14) return;
        const clusters = run.kind === 'block' ? 2 : clamp(Math.round(long / 160), 1, 2);
        for (let cluster = 0; cluster < clusters; cluster++) {
            const fraction = clamp((cluster + 0.5) / clusters + (rng() - 0.5) * 0.1, 0.15, 0.85);
            const centerX = horizontal
                ? run.x + fraction * run.w
                : run.x + (0.35 + rng() * 0.3) * run.w;
            const centerZ = horizontal
                ? run.y + (0.35 + rng() * 0.3) * run.h
                : run.y + fraction * run.h;
            const count = run.kind === 'block' && rng() < 0.35 ? 3 : 2;
            for (let shard = 0; shard < count; shard++) {
                const primary = shard === 0;
                const radius = primary ? 4.2 + rng() * 3.2 : 2.2 + rng() * 2.5;
                const height = primary ? 22 + rng() * 22 : 10 + rng() * 18;
                const tiltX = (rng() - 0.5) * 0.65;
                const tiltZ = (rng() - 0.5) * 0.65;
                const spreadX = Math.max(0, Math.min(10, run.w - 12)) * (primary ? 0.1 : 0.45);
                const spreadZ = Math.max(0, Math.min(10, run.h - 12)) * (primary ? 0.1 : 0.45);
                const px = centerX + (rng() - 0.5) * spreadX;
                const pz = centerZ + (rng() - 0.5) * spreadZ;
                appendCrystalShard(
                    THREE, builder, px, run.height - 2, pz,
                    radius, height, tiltX, tiltZ, palette, rng, true
                );
            }
        }
    }

    function appendFrostedMasonry(THREE, builder, run, palette, rng) {
        appendPrism(builder, run, run.height, palette, { capHeight: 5, inset: 3, baseHeight: 16 });

        // Snow blanket over the top face, kept just inside the prism's cap.
        let snowHeight = 0;
        const snowInset = 4;
        if (run.w - snowInset * 2 > 4 && run.h - snowInset * 2 > 4) {
            snowHeight = 1.6 + rng() * 2.2;
            appendSlab(
                builder,
                run.x + snowInset, run.x + run.w - snowInset,
                run.height, run.height + snowHeight,
                run.y + snowInset, run.y + run.h - snowInset,
                palette.snow.clone().offsetHSL(0, -0.015, -0.06),
                palette.snow.clone().offsetHSL(0, -0.01, -0.02),
                palette.snow.clone().offsetHSL(0, -0.01, 0.02)
            );
        }

        // Frozen battlements, each capped with snow.
        const horizontal = run.w >= run.h;
        const length = Math.max(run.w, run.h);
        const count = run.kind === 'block' ? 1 : clamp(Math.round(length / 190), 1, 2);
        for (let i = 0; i < count; i++) {
            const blockW = Math.min(horizontal ? 8 + rng() * 8 : 5 + rng() * 3, Math.max(4, run.w - 12));
            const blockD = Math.min(horizontal ? 5 + rng() * 3 : 8 + rng() * 8, Math.max(4, run.h - 12));
            const acrossX = run.x + (run.w - blockW) / 2 + (rng() - 0.5) * Math.max(0, run.w - blockW - 10);
            const acrossZ = run.y + (run.h - blockD) / 2 + (rng() - 0.5) * Math.max(0, run.h - blockD - 10);
            const alongCenter = horizontal
                ? run.x + clamp((i + 0.5) / count + (rng() - 0.5) * 0.1, 0.12, 0.88) * run.w
                : run.y + clamp((i + 0.5) / count + (rng() - 0.5) * 0.1, 0.12, 0.88) * run.h;
            const x0 = horizontal ? clamp(alongCenter - blockW / 2, run.x + 6, run.x + run.w - blockW - 6) : acrossX;
            const z0 = horizontal ? acrossZ : clamp(alongCenter - blockD / 2, run.y + 6, run.y + run.h - blockD - 6);
            const blockHeight = 5 + rng() * 7;
            appendSlab(
                builder, x0, x0 + blockW, run.height, run.height + blockHeight,
                z0, z0 + blockD,
                palette.cap.clone().offsetHSL(0, 0, -0.02),
                palette.capTop.clone().offsetHSL(0, 0, -0.02),
                palette.snow.clone().offsetHSL(0, 0, -0.03)
            );
        }

        appendIcicles(THREE, builder, run, palette, rng);
    }

    function appendIceCrystalBarrier(THREE, builder, run, palette, rng) {
        appendPrism(builder, run, run.height, palette, { capHeight: 8, inset: 4, baseHeight: 16 });
        appendIceCrystalCluster(THREE, builder, run, palette, rng);
    }

    function appendFlowerSpecks(THREE, builder, x, y, z, palette, rng, count) {
        for (let i = 0; i < count; i++) {
            const radius = 1 + rng() * 0.8;
            const geometry = new THREE.OctahedronGeometry(radius, 0);
            geometry.scale(1, 0.7, 1);
            geometry.rotateY(rng() * Math.PI * 2);
            geometry.translate(
                x + (rng() - 0.5) * 3.2,
                y + radius * 0.45 + rng() * 0.7,
                z + (rng() - 0.5) * 3.2
            );
            const base = i % 2 === 0 ? palette.flowerWhite : palette.flowerGold;
            const color = base.clone().offsetHSL(
                (rng() - 0.5) * 0.02,
                (rng() - 0.5) * 0.04,
                (rng() - 0.5) * 0.04
            );
            builder.addGeometry(geometry, () => color);
            geometry.dispose();
        }
    }

    function appendCragTooth(THREE, builder, x, z, baseY, radius, height, palette, rng) {
        const geometry = new THREE.ConeGeometry(radius, height, 5, 1, true);
        geometry.scale(1, 1, 0.72 + rng() * 0.4);
        geometry.translate(0, height / 2, 0);
        geometry.rotateY(rng() * Math.PI * 2);
        geometry.translate(x, baseY, z);
        const low = palette.rockLow.clone().lerp(palette.rockHigh, 0.35 + rng() * 0.25);
        const high = palette.rockHigh.clone().lerp(palette.rockTop, 0.6 + rng() * 0.25);
        const colorFor = (px, py) => low.clone().lerp(high, clamp((py - baseY) / height, 0, 1));
        builder.addGeometry(geometry, colorFor);
        geometry.dispose();
    }

    function appendRockOutcrop(THREE, builder, x, z, baseY, radius, palette, rng) {
        const geometry = new THREE.IcosahedronGeometry(radius, 0);
        geometry.scale(1.08, 0.78, 1.08);
        geometry.rotateY(rng() * Math.PI * 2);
        geometry.translate(x, baseY + radius * 0.22, z);
        const color = palette.rockLow.clone().lerp(palette.rockHigh, 0.15 + rng() * 0.65).offsetHSL(
            (rng() - 0.5) * 0.015,
            (rng() - 0.5) * 0.035,
            (rng() - 0.5) * 0.035
        );
        builder.addGeometry(geometry, () => color);
        geometry.dispose();
    }

    function appendHillMounds(THREE, builder, run, height, palette, rng) {
        const horizontal = run.w >= run.h;
        const length = Math.max(run.w, run.h);
        const count = run.kind === 'block' ? 2 : clamp(Math.round(length / 95), 1, 2);
        for (let i = 0; i < count; i++) {
            const radius = (run.kind === 'block' ? 11.5 : 10) + rng() * 5.5;
            const geometry = new THREE.IcosahedronGeometry(radius, 0);
            geometry.scale(1.3, 0.76, 1.3);
            let px;
            let pz;
            if (horizontal) {
                px = run.x + ((i + 0.5) / count) * run.w + (rng() - 0.5) * run.w * 0.14;
                pz = run.y + run.h / 2 + (rng() - 0.5) * run.h * 0.22;
            } else {
                px = run.x + run.w / 2 + (rng() - 0.5) * run.w * 0.22;
                pz = run.y + ((i + 0.5) / count) * run.h + (rng() - 0.5) * run.h * 0.14;
            }
            geometry.rotateY(rng() * Math.PI * 2);
            geometry.translate(px, height + radius * 0.12, pz);
            const color = palette.capTop.clone().lerp(palette.moss, 0.12 + rng() * 0.28).offsetHSL(
                (rng() - 0.5) * 0.018,
                (rng() - 0.5) * 0.04,
                (rng() - 0.5) * 0.04
            );
            builder.addGeometry(geometry, () => color);
            geometry.dispose();
            if (rng() < 0.35) {
                appendFlowerSpecks(
                    THREE, builder, px, height + radius * 0.88, pz,
                    palette, rng, 1 + Math.floor(rng() * 2)
                );
            }
        }
    }

    function appendHighlandHill(THREE, builder, run, palette, rng) {
        // Build the turf core slightly under the declared barrier height, then
        // let the rounded hill mounds supply the crest. The core still covers
        // the full collision footprint well above eye height.
        const hillBase = run.height - 8;
        appendPrism(builder, run, hillBase, palette, { capHeight: 12, inset: 5, baseHeight: 18 });
        appendHillMounds(THREE, builder, run, hillBase, palette, rng);
    }

    function appendHighlandCliff(THREE, builder, run, palette, rng) {
        // The cliff family exposes limestone across the top; turf survives in
        // separate patches so the two highland barrier families read apart.
        const cliffPalette = Object.assign({}, palette, {
            cap: palette.rockHigh,
            capTop: palette.rockTop
        });
        appendPrism(builder, run, run.height, cliffPalette, { capHeight: 8, inset: 4, baseHeight: 16 });

        // Exposed limestone shelves poke through the turf cap at staggered
        // positions so the skyline reads as a broken crag rather than a terrace.
        const shelfCount = run.kind === 'block' ? 2 : 1;
        for (let i = 0; i < shelfCount; i++) {
            const maxW = run.w - 8;
            const maxD = run.h - 8;
            if (maxW < 5 || maxD < 5) break;
            const shelfW = clamp(run.w * (0.28 + rng() * 0.25), 5, maxW);
            const shelfD = clamp(run.h * (0.28 + rng() * 0.25), 5, maxD);
            const x0 = run.x + 4 + rng() * Math.max(0, maxW - shelfW);
            const z0 = run.y + 4 + rng() * Math.max(0, maxD - shelfD);
            const shelfH = 5 + rng() * 6;
            appendSlab(
                builder, x0, x0 + shelfW, run.height, run.height + shelfH, z0, z0 + shelfD,
                palette.rockLow.clone().offsetHSL((rng() - 0.5) * 0.01, -0.02, -0.01),
                palette.rockHigh.clone().offsetHSL((rng() - 0.5) * 0.01, -0.01, 0),
                palette.rockTop.clone().offsetHSL((rng() - 0.5) * 0.01, -0.01, 0.02)
            );
        }

        // Small turf patches soften the rock top without hiding the strata.
        const patchCount = run.kind === 'block' ? 2 : 1;
        for (let i = 0; i < patchCount; i++) {
            const radius = 5 + rng() * 4;
            const reach = radius * 1.3;
            const slackX = Math.max(0, run.w - 8 - reach * 2);
            const slackZ = Math.max(0, run.h - 8 - reach * 2);
            const geometry = new THREE.IcosahedronGeometry(radius, 0);
            geometry.scale(1.3, 0.42, 1.3);
            geometry.rotateY(rng() * Math.PI * 2);
            geometry.translate(
                run.x + 4 + reach + rng() * slackX,
                run.height + radius * 0.06,
                run.y + 4 + reach + rng() * slackZ
            );
            const color = palette.capTop.clone().lerp(palette.moss, 0.18 + rng() * 0.25).offsetHSL(
                (rng() - 0.5) * 0.015, (rng() - 0.5) * 0.035, (rng() - 0.5) * 0.03
            );
            builder.addGeometry(geometry, () => color);
            geometry.dispose();
        }

        const radius = 4.5 + rng() * 3.5;
        appendRockOutcrop(
            THREE, builder,
            run.x + (0.18 + rng() * 0.64) * run.w,
            run.y + (0.18 + rng() * 0.64) * run.h,
            run.height + radius * 0.5, radius, palette, rng
        );
        const toothCount = run.kind === 'block' ? 2 : 1;
        for (let i = 0; i < toothCount; i++) {
            appendCragTooth(
                THREE, builder,
                run.x + (0.16 + rng() * 0.68) * run.w,
                run.y + (0.16 + rng() * 0.68) * run.h,
                run.height, 2.4 + rng() * 1.7, 9 + rng() * 11, palette, rng
            );
        }
        if (rng() < 0.3) appendMossTuft(THREE, builder, run, run.height + 4, palette, rng);
    }

    // ---------------------------------------------------------------------
    // City kit
    // ---------------------------------------------------------------------

    function appendBox(builder, THREE, x, y, z, width, height, depth, color) {
        const geometry = new THREE.BoxGeometry(width, height, depth);
        geometry.translate(x, y, z);
        builder.addGeometry(geometry, () => color);
        geometry.dispose();
    }

    function appendWindowPanel(builder, face, run, x, y, width, height, color) {
        const offset = 0.16;
        if (face === 'south') {
            const z = run.y + run.h + offset;
            builder.addQuad(
                [x - width / 2, y - height / 2, z], [x + width / 2, y - height / 2, z],
                [x + width / 2, y + height / 2, z], [x - width / 2, y + height / 2, z],
                color, color, color, color
            );
        } else if (face === 'north') {
            const z = run.y - offset;
            builder.addQuad(
                [x + width / 2, y - height / 2, z], [x - width / 2, y - height / 2, z],
                [x - width / 2, y + height / 2, z], [x + width / 2, y + height / 2, z],
                color, color, color, color
            );
        } else if (face === 'east') {
            const px = run.x + run.w + offset;
            builder.addQuad(
                [px, y - height / 2, x + width / 2], [px, y - height / 2, x - width / 2],
                [px, y + height / 2, x - width / 2], [px, y + height / 2, x + width / 2],
                color, color, color, color
            );
        } else {
            const px = run.x - offset;
            builder.addQuad(
                [px, y - height / 2, x - width / 2], [px, y - height / 2, x + width / 2],
                [px, y + height / 2, x + width / 2], [px, y + height / 2, x - width / 2],
                color, color, color, color
            );
        }
    }

    function appendCityWindows(THREE, builder, run, palette, rng) {
        const height = run.height;
        const floorStep = 18;
        const floors = Math.min(4, Math.max(1, Math.floor((height - 22) / floorStep)));
        const columns = Math.max(1, Math.min(5, Math.floor(run.w / 24)));

        for (let floor = 0; floor < floors; floor++) {
            const windowY = 17 + floor * floorStep;
            if (windowY + 5 > height - 6) break;
            for (let col = 0; col < columns; col++) {
                const usable = Math.max(12, run.w - 20);
                const windowX = run.w <= 28
                    ? run.x + run.w / 2
                    : run.x + 10 + (col + 0.5) * (usable / columns);
                const lit = rng() < 0.22;
                const color = lit ? palette.windowLit : palette.window;
                appendWindowPanel(builder, 'south', run, windowX, windowY + 4, 7, 9, color);
                appendWindowPanel(builder, 'north', run, windowX, windowY + 4, 7, 9, color);
            }
        }

        const sideColumns = Math.max(1, Math.min(3, Math.floor(run.h / 24)));
        for (let floor = 0; floor < floors; floor++) {
            const windowY = 17 + floor * floorStep;
            if (windowY + 5 > height - 6) break;
            for (let col = 0; col < sideColumns; col++) {
                const usable = Math.max(12, run.h - 20);
                const windowZ = run.h <= 28
                    ? run.y + run.h / 2
                    : run.y + 10 + (col + 0.5) * (usable / sideColumns);
                const lit = rng() < 0.2;
                const color = lit ? palette.windowLit : palette.window;
                appendWindowPanel(builder, 'west', run, windowZ, windowY + 4, 7, 9, color);
                appendWindowPanel(builder, 'east', run, windowZ, windowY + 4, 7, 9, color);
            }
        }
    }

    function appendCityBrick(THREE, builder, run, palette, rng) {
        appendPrism(builder, run, run.height, palette, { capHeight: 6, inset: 3, baseHeight: 12 });
        appendCityWindows(THREE, builder, run, palette, rng);

        // Rooftop plant and stair bulkheads, kept inside the collision footprint.
        const unitCount = run.w > 34 && run.h > 34 ? 2 : 1;
        for (let i = 0; i < unitCount; i++) {
            const unitW = Math.min(9, run.w * 0.28);
            const unitD = Math.min(9, run.h * 0.28);
            const x = run.x + run.w * (unitCount === 1 ? 0.5 : (0.32 + i * 0.36));
            const z = run.y + run.h * (0.36 + rng() * 0.28);
            appendBox(builder, THREE, x, run.height + 3, z, unitW, 6, unitD,
                palette.cap.clone().offsetHSL(0, 0, 0.03));
        }

        // A pale string course at each floor edge catches the light.
        const bands = Math.min(3, Math.max(1, Math.floor((run.height - 24) / 26)));
        for (let i = 1; i <= bands; i++) {
            const y = 12 + i * 24;
            if (y > run.height - 8) break;
            appendBox(builder, THREE, run.x + run.w / 2, y, run.y + run.h + 0.45,
                run.w - 2, 1.5, 0.9, palette.mortar);
            appendBox(builder, THREE, run.x + run.w / 2, y, run.y - 0.45,
                run.w - 2, 1.5, 0.9, palette.mortar);
        }
    }

    function appendCityGlass(THREE, builder, run, palette, rng) {
        appendPrism(builder, run, run.height, palette, { capHeight: 3, inset: 2, baseHeight: 10 });

        const bandStep = 14;
        const bands = Math.min(8, Math.max(2, Math.floor((run.height - 16) / bandStep)));
        for (let i = 1; i <= bands; i++) {
            const y = 8 + i * bandStep;
            if (y > run.height - 4) break;
            appendBox(builder, THREE, run.x + run.w / 2, y, run.y + run.h + 0.4,
                run.w - 1, 1.2, 0.8, palette.frame);
            appendBox(builder, THREE, run.x + run.w / 2, y, run.y - 0.4,
                run.w - 1, 1.2, 0.8, palette.frame);
            appendBox(builder, THREE, run.x + run.w + 0.4, y, run.y + run.h / 2,
                0.8, 1.2, run.h - 1, palette.frame);
            appendBox(builder, THREE, run.x - 0.4, y, run.y + run.h / 2,
                0.8, 1.2, run.h - 1, palette.frame);
        }

        const corners = [
            [run.x + 2, run.y + 2], [run.x + run.w - 2, run.y + 2],
            [run.x + 2, run.y + run.h - 2], [run.x + run.w - 2, run.y + run.h - 2]
        ];
        corners.forEach((corner) => {
            appendBox(builder, THREE, corner[0], run.height / 2, corner[1],
                2.2, run.height, 2.2, palette.frame);
        });

        const windowRows = Math.min(4, Math.max(2, Math.floor((run.height - 20) / 18)));
        for (let row = 0; row < windowRows; row++) {
            const y = 16 + row * 18;
            if (y + 5 > run.height - 4) break;
            const cols = Math.max(2, Math.min(5, Math.floor(run.w / 16)));
            for (let col = 0; col < cols; col++) {
                const x = run.x + 5 + (col + 0.5) * ((run.w - 10) / cols);
                const lit = rng() < 0.3;
                const color = lit ? palette.windowLit : palette.window;
                appendWindowPanel(builder, 'south', run, x, y, 5, 7, color);
                appendWindowPanel(builder, 'north', run, x, y, 5, 7, color);
            }
        }

        appendBox(builder, THREE, run.x + run.w / 2, run.height + 9, run.y + run.h / 2,
            1.1, 18, 1.1, palette.frame);
        const beacon = new THREE.SphereGeometry(1.8, 6, 4);
        beacon.translate(run.x + run.w / 2, run.height + 19, run.y + run.h / 2);
        builder.addGeometry(beacon, () => palette.windowLit);
        beacon.dispose();
    }

    function appendClockTower(THREE, builder, landmark, rng) {
        const support = landmark.support;
        const base = landmark.baseHeight;
        const brick = makeBarrierPalette(THREE, 'city-brick', rng);
        const glass = makeBarrierPalette(THREE, 'city-glass', rng);
        appendPrism(builder, support, base, brick, { capHeight: 4, inset: 2, baseHeight: 8 });

        const cx = landmark.x;
        const cz = landmark.y;
        const shaftHeight = 58;
        const shaftTop = base + shaftHeight;
        appendBox(builder, THREE, cx, base + shaftHeight / 2, cz, 20, shaftHeight, 20,
            brick.bodyHigh);

        // Corner quoins and a mid-band keep the shaft from reading as a plain box.
        const quoins = [
            [cx - 10.2, cz - 10.2], [cx + 10.2, cz - 10.2],
            [cx - 10.2, cz + 10.2], [cx + 10.2, cz + 10.2]
        ];
        quoins.forEach((quoin) => {
            appendBox(builder, THREE, quoin[0], base + shaftHeight / 2, quoin[1],
                3, shaftHeight, 3, brick.trim);
        });
        [0.3, 0.62].forEach((fraction) => {
            const y = base + shaftHeight * fraction;
            appendBox(builder, THREE, cx, y, cz, 22, 1.6, 22, brick.trim);
        });

        const housingHeight = 18;
        const housingBase = shaftTop;
        appendBox(builder, THREE, cx, housingBase + housingHeight / 2, cz, 26, housingHeight, 26,
            glass.bodyLow);
        appendBox(builder, THREE, cx, housingBase + housingHeight + 1.5, cz, 28, 3, 28,
            brick.trim);

        const clockY = housingBase + housingHeight * 0.52;
        const clockRadius = 7.6;
        const faces = [
            { nx: 0, nz: 1, x: cx, z: cz + 13.2, rotX: Math.PI / 2, rotZ: 0 },
            { nx: 0, nz: -1, x: cx, z: cz - 13.2, rotX: Math.PI / 2, rotZ: 0 },
            { nx: 1, nz: 0, x: cx + 13.2, z: cz, rotX: Math.PI / 2, rotZ: Math.PI / 2 },
            { nx: -1, nz: 0, x: cx - 13.2, z: cz, rotX: Math.PI / 2, rotZ: Math.PI / 2 }
        ];
        faces.forEach((face) => {
            const rim = new THREE.CylinderGeometry(clockRadius + 1.1, clockRadius + 1.1, 1.1, 20);
            rim.rotateX(face.rotX);
            rim.rotateZ(face.rotZ);
            rim.translate(face.x, clockY, face.z);
            builder.addGeometry(rim, () => brick.cap);
            rim.dispose();

            const dial = new THREE.CylinderGeometry(clockRadius, clockRadius, 1.35, 20);
            dial.rotateX(face.rotX);
            dial.rotateZ(face.rotZ);
            dial.translate(face.x, clockY, face.z);
            builder.addGeometry(dial, () => brick.trim);
            dial.dispose();

            const handX = face.nz !== 0 ? 1.35 : 0.9;
            const handZ = face.nz !== 0 ? 0.9 : 1.35;
            appendBox(builder, THREE, face.x, clockY + 2.4, face.z, handX, 5, handZ, brick.cap);
            appendBox(builder, THREE, face.x + (face.nx !== 0 ? 0 : 2.2), clockY, face.z + (face.nz !== 0 ? 2.2 : 0),
                5.2, 1.4, 0.9, brick.cap);
        });

        const roofY = housingBase + housingHeight + 3;
        const roof = new THREE.ConeGeometry(16.5, 18, 4);
        roof.rotateY(Math.PI / 4);
        roof.translate(cx, roofY + 9, cz);
        builder.addGeometry(roof, (x, y) => {
            const t = clamp((y - roofY) / 18, 0, 1);
            return brick.cap.clone().lerp(brick.trim, 0.25 + t * 0.25);
        });
        roof.dispose();

        appendBox(builder, THREE, cx, roofY + 18 + 8, cz, 2.2, 16, 2.2, brick.trim);
        const finial = new THREE.SphereGeometry(2.4, 8, 6);
        finial.translate(cx, roofY + 18 + 17, cz);
        builder.addGeometry(finial, () => glass.windowLit);
        finial.dispose();

        appendBox(builder, THREE, cx, base + 6, cz + 10.4, 6, 12, 1.2, brick.cap);
    }

    function appendWaterTower(THREE, builder, landmark, rng) {
        const support = landmark.support;
        const base = landmark.baseHeight;
        const brick = makeBarrierPalette(THREE, 'city-brick', rng);
        appendPrism(builder, support, base, brick, { capHeight: 4, inset: 2, baseHeight: 8 });

        const cx = landmark.x;
        const cz = landmark.y;
        const legTop = base + 26;
        const legOffsets = [
            [-9, -9], [9, -9], [-9, 9], [9, 9]
        ];
        legOffsets.forEach((offset) => {
            appendBox(builder, THREE, cx + offset[0], base + 13, cz + offset[1],
                2.4, 26, 2.4, brick.cap);
        });
        [-1, 1].forEach((dir) => {
            const cross = new THREE.BoxGeometry(18, 1.1, 1.1);
            cross.translate(cx, legTop - 8, cz + dir * 9);
            builder.addGeometry(cross, () => brick.trim);
            cross.dispose();
        });

        const tankRadius = 13;
        const tank = new THREE.CylinderGeometry(tankRadius, tankRadius * 1.04, 22, 14);
        tank.translate(cx, legTop + 11, cz);
        builder.addGeometry(tank, (x, y) => {
            const t = clamp((y - legTop) / 22, 0, 1);
            return brick.bodyLow.clone().lerp(brick.bodyHigh, 0.35 + t * 0.4);
        });
        tank.dispose();

        [-1, 1].forEach((dir) => {
            const hoop = new THREE.TorusGeometry(tankRadius + 0.5, 0.8, 4, 18);
            hoop.rotateX(Math.PI / 2);
            hoop.translate(cx, legTop + 11 + dir * 7, cz);
            builder.addGeometry(hoop, () => brick.cap);
            hoop.dispose();
        });

        const roof = new THREE.ConeGeometry(tankRadius + 2.2, 9, 14);
        roof.translate(cx, legTop + 26.5, cz);
        builder.addGeometry(roof, () => brick.trim);
        roof.dispose();

        for (let i = 0; i < 8; i++) {
            const step = new THREE.BoxGeometry(1.6, 0.8, 1.6);
            step.translate(cx + tankRadius + 3.2, legTop - 6 + i * 3.4, cz);
            builder.addGeometry(step, () => brick.trim);
            step.dispose();
        }
    }

    function appendCityPlaza(THREE, builder, landmark, rng) {
        if (rng() < 0.62) {
            appendClockTower(THREE, builder, landmark, rng);
        } else {
            appendWaterTower(THREE, builder, landmark, rng);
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
            } else if (run.family === 'sandstone-cliff') {
                appendTerracedCliff(THREE, builder, run, palette, rng);
            } else if (run.family === 'sunbrick-ruin') {
                appendPrism(builder, run, run.height, palette, { capHeight: 5, inset: 4, baseHeight: 16 });
                appendRuinCrest(THREE, builder, run, palette, rng);
            } else if (run.family === 'frosted-masonry') {
                appendFrostedMasonry(THREE, builder, run, palette, rng);
            } else if (run.family === 'ice-crystal') {
                appendIceCrystalBarrier(THREE, builder, run, palette, rng);
            } else if (run.family === 'grassy-hill') {
                appendHighlandHill(THREE, builder, run, palette, rng);
            } else if (run.family === 'limestone-cliff') {
                appendHighlandCliff(THREE, builder, run, palette, rng);
            } else if (run.family === 'city-brick') {
                appendCityBrick(THREE, builder, run, palette, rng);
            } else if (run.family === 'city-glass') {
                appendCityGlass(THREE, builder, run, palette, rng);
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

    function appendMonolith(THREE, builder, x, baseY, z, width, depth, height, rotationY, tiltX, tiltZ, palette, rng) {
        const geometry = new THREE.CylinderGeometry(0.72, 1, height, 5, 1, false);
        geometry.scale(width / 2, 1, depth / 2);
        geometry.translate(0, height / 2, 0);
        geometry.rotateY(rotationY);
        geometry.rotateX(tiltX);
        geometry.rotateZ(tiltZ);
        geometry.translate(x, baseY, z);
        const low = palette.bodyLow.clone().lerp(palette.rockLow, 0.55).offsetHSL(
            (rng() - 0.5) * 0.012, -0.015, (rng() - 0.5) * 0.025
        );
        const high = palette.rockHigh.clone().lerp(palette.rockTop, 0.45).offsetHSL(
            (rng() - 0.5) * 0.012, -0.01, (rng() - 0.5) * 0.025
        );
        const colorFor = (px, py) => low.clone().lerp(high, clamp((py - baseY) / height, 0, 1));
        builder.addGeometry(geometry, colorFor);
        geometry.dispose();
    }

    function appendStoneCircle(THREE, builder, landmark, rng) {
        const support = landmark.support;
        const cx = landmark.x;
        const cz = landmark.y;
        const grassPalette = makeBarrierPalette(THREE, 'grassy-hill', rng);
        const stonePalette = makeBarrierPalette(THREE, 'limestone-cliff', rng);
        const plinthTop = landmark.baseHeight + 20;
        appendPrism(builder, support, plinthTop, stonePalette, { capHeight: 8, inset: 3, baseHeight: 10 });

        // Four low ring stones flank a trilithon gate. The open gate gives
        // the landmark a readable silhouette from every approach.
        const ringCount = 4;
        const ringRadius = 9.4;
        for (let i = 0; i < ringCount; i++) {
            const angle = Math.PI / 4 + (i / ringCount) * Math.PI * 2 + (rng() - 0.5) * 0.13;
            const px = cx + Math.cos(angle) * ringRadius;
            const pz = cz + Math.sin(angle) * ringRadius;
            appendMonolith(
                THREE, builder, px, plinthTop, pz,
                3.4 + rng() * 1.0, 2.2 + rng() * 0.7, 15 + rng() * 8,
                -angle + (rng() - 0.5) * 0.24,
                (rng() - 0.5) * 0.1, (rng() - 0.5) * 0.1,
                stonePalette, rng
            );
        }

        const gateDepth = 8.7;
        const gateHeight = 46 + rng() * 6;
        for (let i = 0; i < 2; i++) {
            const pz = cz + (i === 0 ? -gateDepth : gateDepth);
            appendMonolith(
                THREE, builder, cx, plinthTop, pz,
                5.4, 3.8, gateHeight,
                (rng() - 0.5) * 0.08, (rng() - 0.5) * 0.04, (rng() - 0.5) * 0.04,
                stonePalette, rng
            );
        }
        const gateTop = plinthTop + gateHeight;
        appendSlab(
            builder, cx - 4.2, cx + 4.2, gateTop, gateTop + 5, cz - 11.2, cz + 11.2,
            stonePalette.rockLow.clone(), stonePalette.rockHigh.clone(), stonePalette.rockTop.clone()
        );

        // A broad centre stone braces the capstone and anchors the henge.
        appendMonolith(
            THREE, builder, cx, plinthTop, cz,
            8.8, 5.8, gateHeight - 3,
            rng() * Math.PI, (rng() - 0.5) * 0.04, (rng() - 0.5) * 0.04,
            stonePalette, rng
        );

        for (let i = 0; i < 3; i++) {
            const angle = rng() * Math.PI * 2;
            const distance = 10.6 + rng() * 1.2;
            const radius = 2.6 + rng() * 2.0;
            appendRockOutcrop(
                THREE, builder,
                cx + Math.cos(angle) * distance, cz + Math.sin(angle) * distance,
                plinthTop + radius * 0.2, radius, stonePalette, rng
            );
        }
        for (let i = 0; i < 4; i++) {
            const angle = rng() * Math.PI * 2;
            const distance = 4.2 + rng() * 4.4;
            appendFlowerSpecks(
                THREE, builder,
                cx + Math.cos(angle) * distance, plinthTop + 0.2,
                cz + Math.sin(angle) * distance,
                grassPalette, rng, 2
            );
        }
    }

    /**
     * Frost spire: a tall central blade with leaning satellite shards on a
     * snow-capped plinth. It grows through the wall top so it remains
     * readable from both camera modes.
     */
    function appendFrostSpire(THREE, builder, landmark, rng) {
        const support = landmark.support;
        const cx = landmark.x;
        const cz = landmark.y;
        const stonePalette = makeBarrierPalette(THREE, 'frosted-masonry', rng);
        const icePalette = makeBarrierPalette(THREE, 'ice-crystal', rng);
        const plinthTop = landmark.baseHeight + 24;
        appendPrism(builder, support, plinthTop, stonePalette, { capHeight: 5, inset: 3, baseHeight: 10 });
        appendSlab(
            builder,
            support.x + 4, support.x + support.w - 4,
            plinthTop, plinthTop + 2.4,
            support.y + 4, support.y + support.h - 4,
            stonePalette.snow.clone().offsetHSL(0, -0.015, -0.05),
            stonePalette.snow.clone().offsetHSL(0, -0.01, -0.02),
            stonePalette.snow.clone().offsetHSL(0, -0.01, 0.02)
        );
        const baseY = plinthTop + 2.4;
        appendSnowMounds(THREE, builder, support, baseY, stonePalette, rng, 4, 2);

        // The central blade is the skyline anchor; the surrounding shards
        // lean outward so the landmark reads as a crown rather than a pine.
        appendCrystalShard(
            THREE, builder, cx, baseY, cz,
            9.5, 138 + rng() * 26, (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.06,
            icePalette, rng
        );
        const satelliteCount = 5;
        for (let i = 0; i < satelliteCount; i++) {
            const angle = (i / satelliteCount) * Math.PI * 2 + rng() * 0.35;
            const distance = 7 + rng() * 4.5;
            const px = cx + Math.cos(angle) * distance;
            const pz = cz + Math.sin(angle) * distance;
            const radius = 3.2 + rng() * 2.6;
            const height = 46 + rng() * 52;
            const tilt = 0.22 + rng() * 0.24;
            appendCrystalShard(
                THREE, builder, px, baseY, pz,
                radius, height, Math.sin(angle) * tilt, -Math.cos(angle) * tilt,
                icePalette, rng
            );
        }
        for (let i = 0; i < 3; i++) {
            const angle = rng() * Math.PI * 2;
            const distance = 4 + rng() * 6;
            appendCrystalShard(
                THREE, builder, cx + Math.cos(angle) * distance, baseY, cz + Math.sin(angle) * distance,
                2 + rng() * 1.4, 18 + rng() * 26,
                (rng() - 0.5) * 0.5, (rng() - 0.5) * 0.5,
                icePalette, rng
            );
        }
    }

    /**
     * Sun arch: four sandstone piers on a plinth carry a square sun-bleached
     * canopy, with a teal-glazed inlay and a floating golden sunstone. It is
     * readable from every camera yaw and stands high enough to update the
     * 2.5D skyline without changing the collision footprint.
     */
    function appendSunArch(THREE, builder, landmark, rng) {
        const support = landmark.support;
        const cx = landmark.x;
        const cz = landmark.y;
        const palette = makeBarrierPalette(THREE, 'sandstone-cliff', rng);
        const plinthTop = landmark.baseHeight + 24;
        appendPrism(builder, support, plinthTop, palette, { capHeight: 4, inset: 3, baseHeight: 9 });

        const pillarOffset = 8.1;
        const pillarWidth = 4.2;
        const pillarHeight = 68 + rng() * 22;
        const pillarLow = palette.bodyHigh.clone().offsetHSL(0, -0.02, 0.02);
        const pillarHigh = palette.cap.clone();
        const pillarTop = palette.capTop.clone();
        for (let ix = 0; ix < 2; ix++) {
            for (let iz = 0; iz < 2; iz++) {
                const px = cx + (ix === 0 ? -pillarOffset : pillarOffset);
                const pz = cz + (iz === 0 ? -pillarOffset : pillarOffset);
                appendSlab(
                    builder,
                    px - pillarWidth / 2, px + pillarWidth / 2,
                    plinthTop, plinthTop + pillarHeight,
                    pz - pillarWidth / 2, pz + pillarWidth / 2,
                    pillarLow, pillarHigh, pillarTop
                );
            }
        }

        const beamY = plinthTop + pillarHeight;
        const beamHeight = 7;
        const beamDepth = 5.2;
        const beamLow = palette.base.clone();
        const beamHigh = palette.cap.clone();
        const beamTop = palette.capTop.clone();
        const beamSpan = pillarOffset + pillarWidth / 2 + 0.7;
        for (let iz = 0; iz < 2; iz++) {
            const bz = cz + (iz === 0 ? -pillarOffset : pillarOffset);
            appendSlab(
                builder, cx - beamSpan, cx + beamSpan,
                beamY, beamY + beamHeight,
                bz - beamDepth / 2, bz + beamDepth / 2,
                beamLow, beamHigh, beamTop
            );
        }
        for (let ix = 0; ix < 2; ix++) {
            const bx = cx + (ix === 0 ? -pillarOffset : pillarOffset);
            appendSlab(
                builder, bx - beamDepth / 2, bx + beamDepth / 2,
                beamY, beamY + beamHeight,
                cz - beamSpan, cz + beamSpan,
                beamLow, beamHigh, beamTop
            );
        }

        const roofY = beamY + beamHeight;
        appendSlab(
            builder, cx - 10.5, cx + 10.5, roofY, roofY + 4, cz - 10.5, cz + 10.5,
            palette.cap.clone(), palette.capTop.clone(), palette.capTop.clone()
        );
        appendSlab(
            builder, cx - 7.2, cx + 7.2, roofY + 4, roofY + 5.5, cz - 7.2, cz + 7.2,
            palette.accent.clone(), palette.accent.clone().offsetHSL(0, 0, 0.03),
            palette.accent.clone().offsetHSL(0, 0, 0.03)
        );
        appendSlab(
            builder, cx - 4.4, cx + 4.4, roofY + 5.5, roofY + 10.5, cz - 4.4, cz + 4.4,
            palette.cap.clone(), palette.capTop.clone(), palette.capTop.clone()
        );

        const orbRadius = 7.5;
        const orbY = roofY + 10.5 + orbRadius + 2;
        const orbGeometry = new THREE.IcosahedronGeometry(orbRadius, 1);
        orbGeometry.translate(cx, orbY, cz);
        const sunLow = new THREE.Color(0xd98c2f);
        const sunHigh = new THREE.Color(0xffcf66);
        builder.addGeometry(orbGeometry, (x, y) => {
            return sunLow.clone().lerp(sunHigh, clamp((y - (orbY - orbRadius)) / (orbRadius * 2), 0, 1));
        });
        orbGeometry.dispose();
    }

    function buildLandmarkGeometry(THREE, plan) {
        const builder = new MeshBuilder(THREE);
        plan.landmarks.forEach((landmark) => {
            const rng = makeRng(landmark.seed);
            if (landmark.kind === 'sun-arch') {
                appendSunArch(THREE, builder, landmark, rng);
                return;
            }
            if (landmark.kind === 'frost-spire') {
                appendFrostSpire(THREE, builder, landmark, rng);
                return;
            }
            if (landmark.kind === 'stone-circle') {
                appendStoneCircle(THREE, builder, landmark, rng);
                return;
            }
            if (landmark.kind === 'city-plaza') {
                appendCityPlaza(THREE, builder, landmark, rng);
                return;
            }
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

    function drawWrappedEllipse(ctx, x, y, radiusX, radiusY, rotation, width, height, color, alpha) {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = color;
        const bound = Math.max(radiusX, radiusY);
        for (let ox = -width; ox <= width; ox += width) {
            for (let oy = -height; oy <= height; oy += height) {
                if (x + ox + bound < 0 || x + ox - bound > width) continue;
                if (y + oy + bound < 0 || y + oy - bound > height) continue;
                ctx.beginPath();
                ctx.ellipse(x + ox, y + oy, radiusX, radiusY, rotation, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.restore();
    }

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

    function makeVerdantGroundTexture(THREE, plan) {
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

    function makeSunstoneGroundTexture(THREE, plan) {
        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const rng = makeRng((plan.seed ^ 0x715e11) >>> 0);
        ctx.fillStyle = '#70502f';
        ctx.fillRect(0, 0, size, size);

        const patchColors = ['#62422a', '#7e5837', '#8a603c', '#68472b', '#936840', '#5a3c27'];
        for (let i = 0; i < 36; i++) {
            drawWrappedCircle(
                ctx, rng() * size, rng() * size, 14 + rng() * 42, size, size,
                patchColors[Math.floor(rng() * patchColors.length)], 0.06 + rng() * 0.08
            );
        }

        // Broad wind-shaped dune ribbons, wrapped at the tile seam.
        for (let i = 0; i < 8; i++) {
            const baseY = rng() * size;
            const amplitude = 6 + rng() * 15;
            const phase = rng() * Math.PI * 2;
            const frequency = 0.011 + rng() * 0.012;
            const ribbonAlpha = 0.045 + rng() * 0.035;
            const ribbonColor = i % 2 === 0 ? '#c18d59' : '#5f412a';
            const ribbonWidth = 18 + rng() * 28;
            for (let wrap = -1; wrap <= 1; wrap++) {
                ctx.save();
                ctx.globalAlpha = ribbonAlpha;
                ctx.strokeStyle = ribbonColor;
                ctx.lineWidth = ribbonWidth;
                ctx.lineCap = 'round';
                ctx.beginPath();
                for (let x = -24; x <= size + 24; x += 16) {
                    const y = baseY + wrap * size + Math.sin(x * frequency + phase) * amplitude;
                    if (x === -24) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                }
                ctx.stroke();
                ctx.restore();
            }
        }

        // Small wind ripples.
        for (let i = 0; i < 260; i++) {
            const x = rng() * size;
            const y = rng() * size;
            const length = 10 + rng() * 28;
            const lift = (rng() - 0.5) * 5;
            ctx.save();
            ctx.globalAlpha = 0.07 + rng() * 0.12;
            ctx.strokeStyle = i % 2 === 0 ? '#c1925e' : '#65462d';
            ctx.lineWidth = 0.7 + rng() * 1.1;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.quadraticCurveTo(x + length * 0.5, y + lift, x + length, y + lift * 0.3);
            ctx.stroke();
            ctx.restore();
        }

        const speckColors = ['#593f28', '#bb8b57', '#9d764a', '#c59a65'];
        for (let i = 0; i < 620; i++) {
            ctx.save();
            ctx.globalAlpha = 0.14 + rng() * 0.24;
            ctx.fillStyle = speckColors[Math.floor(rng() * speckColors.length)];
            const x = Math.floor(rng() * size);
            const y = Math.floor(rng() * size);
            const length = 1 + Math.floor(rng() * 3);
            if (rng() > 0.42) ctx.fillRect(x, y, length, 1);
            else ctx.fillRect(x, y, 1, length);
            ctx.restore();
        }

        // Sun-warmed pebbles with a tiny highlight, plus broken dry-earth marks.
        for (let i = 0; i < 46; i++) {
            const x = rng() * size;
            const y = rng() * size;
            const radius = 1.2 + rng() * 3.4;
            drawWrappedCircle(ctx, x, y, radius, size, size, '#5e4029', 0.38 + rng() * 0.2);
            drawWrappedCircle(ctx, x - radius * 0.3, y - radius * 0.35, radius * 0.45, size, size, '#c79a63', 0.4);
        }
        for (let i = 0; i < 14; i++) {
            const x = rng() * size;
            const y = rng() * size;
            ctx.save();
            ctx.globalAlpha = 0.22 + rng() * 0.15;
            ctx.strokeStyle = '#59402b';
            ctx.lineWidth = 0.8 + rng() * 0.8;
            ctx.beginPath();
            ctx.moveTo(x, y);
            let px = x;
            let py = y;
            for (let step = 0; step < 4; step++) {
                px += (rng() - 0.5) * 22;
                py += (rng() - 0.5) * 14;
                ctx.lineTo(px, py);
            }
            ctx.stroke();
            ctx.restore();
        }

        // Sparse sun-dried grass clusters.
        for (let i = 0; i < 12; i++) {
            const x = rng() * size;
            const y = rng() * size;
            for (let blade = 0; blade < 3; blade++) {
                ctx.save();
                ctx.globalAlpha = 0.32 + rng() * 0.2;
                ctx.strokeStyle = blade % 2 === 0 ? '#8f7a4b' : '#9b8351';
                ctx.lineWidth = 0.7;
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x + (rng() - 0.5) * 7, y - 2 - rng() * 4);
                ctx.stroke();
                ctx.restore();
            }
        }

        const texture = new THREE.CanvasTexture(canvas);
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 2;
        return texture;
    }

    function makeFrostspireGroundTexture(THREE, plan) {
        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const rng = makeRng((plan.seed ^ 0x2f0517e) >>> 0);
        ctx.fillStyle = '#364451';
        ctx.fillRect(0, 0, size, size);

        const slateColors = ['#2b3743', '#3d4b59', '#48596a', '#303d4a', '#536576', '#28333f'];
        for (let i = 0; i < 38; i++) {
            drawWrappedCircle(
                ctx, rng() * size, rng() * size, 14 + rng() * 42, size, size,
                slateColors[Math.floor(rng() * slateColors.length)], 0.06 + rng() * 0.08
            );
        }

        // Pale frost and snow patches collecting in shallow hollows.
        const frostColors = ['#93a8b7', '#b1c3d0', '#c5d6e0', '#7d92a3'];
        for (let i = 0; i < 16; i++) {
            drawWrappedEllipse(
                ctx, rng() * size, rng() * size, 18 + rng() * 52, 7 + rng() * 16,
                (rng() - 0.5) * 0.7, size, size,
                frostColors[Math.floor(rng() * frostColors.length)], 0.045 + rng() * 0.055
            );
        }

        // Frozen puddles: elliptical, wind-stretched, and cracked.
        for (let i = 0; i < 10; i++) {
            const x = rng() * size;
            const y = rng() * size;
            const radius = 7 + rng() * 14;
            const stretch = 1.2 + rng() * 0.8;
            const rotation = (rng() - 0.5) * 0.7;
            drawWrappedEllipse(ctx, x, y, radius * stretch, radius, rotation, size, size, '#a7c0cf', 0.11);
            drawWrappedEllipse(ctx, x - radius * 0.12, y - radius * 0.18, radius * stretch * 0.55, radius * 0.55, rotation, size, size, '#d5e6ee', 0.10);
            ctx.save();
            ctx.globalAlpha = 0.2;
            ctx.strokeStyle = '#e8f4f8';
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(x - radius * stretch * 0.55, y + radius * 0.1);
            ctx.lineTo(x - radius * 0.1, y - radius * 0.25);
            ctx.lineTo(x + radius * stretch * 0.35, y + radius * 0.15);
            ctx.stroke();
            ctx.restore();
        }

        // Faint wind-blown snow streaks.
        for (let i = 0; i < 150; i++) {
            const x = rng() * size;
            const y = rng() * size;
            const length = 10 + rng() * 34;
            const lift = (rng() - 0.5) * 4;
            ctx.save();
            ctx.globalAlpha = 0.06 + rng() * 0.11;
            ctx.strokeStyle = i % 2 === 0 ? '#d4e4ec' : '#7e93a2';
            ctx.lineWidth = 0.6 + rng() * 1.0;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.quadraticCurveTo(x + length * 0.5, y + lift, x + length, y + lift * 0.25);
            ctx.stroke();
            ctx.restore();
        }

        const speckColors = ['#b8cad6', '#d4e2ea', '#1f2a35', '#768a9a'];
        for (let i = 0; i < 560; i++) {
            ctx.save();
            ctx.globalAlpha = 0.12 + rng() * 0.22;
            ctx.fillStyle = speckColors[Math.floor(rng() * speckColors.length)];
            const x = Math.floor(rng() * size);
            const y = Math.floor(rng() * size);
            const length = 1 + Math.floor(rng() * 3);
            if (rng() > 0.45) ctx.fillRect(x, y, length, 1);
            else ctx.fillRect(x, y, 1, length);
            ctx.restore();
        }

        // Thin fractures in the slate.
        for (let i = 0; i < 18; i++) {
            const x = rng() * size;
            const y = rng() * size;
            ctx.save();
            ctx.globalAlpha = 0.16 + rng() * 0.14;
            ctx.strokeStyle = i % 3 === 0 ? '#b7d0dd' : '#202b36';
            ctx.lineWidth = 0.7 + rng() * 0.9;
            ctx.beginPath();
            ctx.moveTo(x, y);
            let px = x;
            let py = y;
            for (let step = 0; step < 4; step++) {
                px += (rng() - 0.5) * 24;
                py += (rng() - 0.5) * 15;
                ctx.lineTo(px, py);
            }
            ctx.stroke();
            ctx.restore();
        }

        // Tiny snow crystal clusters.
        for (let i = 0; i < 26; i++) {
            const x = rng() * size;
            const y = rng() * size;
            ctx.save();
            ctx.globalAlpha = 0.28 + rng() * 0.22;
            ctx.strokeStyle = '#e1eef4';
            ctx.lineWidth = 0.7;
            for (let arm = 0; arm < 3; arm++) {
                const angle = arm * Math.PI / 3 + rng() * 0.1;
                ctx.beginPath();
                ctx.moveTo(x - Math.cos(angle) * 3, y - Math.sin(angle) * 3);
                ctx.lineTo(x + Math.cos(angle) * 3, y + Math.sin(angle) * 3);
                ctx.stroke();
            }
            ctx.restore();
        }

        const texture = new THREE.CanvasTexture(canvas);
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 2;
        return texture;
    }

    function makeHighlandGroundTexture(THREE, plan) {
        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const rng = makeRng((plan.seed ^ 0x68696768) >>> 0);
        ctx.fillStyle = '#334c21';
        ctx.fillRect(0, 0, size, size);

        const grassColors = ['#2a401a', '#3a5626', '#44612d', '#2e4620', '#334f22', '#263a18'];
        for (let i = 0; i < 40; i++) {
            drawWrappedEllipse(
                ctx, rng() * size, rng() * size, 20 + rng() * 54, 10 + rng() * 26,
                (rng() - 0.5) * 0.8, size, size,
                grassColors[Math.floor(rng() * grassColors.length)], 0.05 + rng() * 0.07
            );
        }

        const bladeColors = ['#253718', '#4d652f', '#5c7538', '#405728'];
        for (let i = 0; i < 360; i++) {
            ctx.save();
            ctx.globalAlpha = 0.10 + rng() * 0.16;
            ctx.strokeStyle = bladeColors[Math.floor(rng() * bladeColors.length)];
            ctx.lineWidth = 0.7 + rng() * 0.7;
            const x = rng() * size;
            const y = rng() * size;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + (rng() - 0.5) * 5, y - 2 - rng() * 4);
            ctx.stroke();
            ctx.restore();
        }

        // Shallow flat stones, half swallowed by turf.
        for (let i = 0; i < 14; i++) {
            const x = rng() * size;
            const y = rng() * size;
            const rx = 4 + rng() * 10;
            const ry = 2.5 + rng() * 6;
            const rotation = (rng() - 0.5) * 0.9;
            drawWrappedEllipse(ctx, x, y, rx, ry, rotation, size, size, '#5f6b5e', 0.15 + rng() * 0.1);
            drawWrappedEllipse(ctx, x - rx * 0.18, y - ry * 0.2, rx * 0.55, ry * 0.5, rotation, size, size, '#84907f', 0.16);
            ctx.save();
            ctx.globalAlpha = 0.18;
            ctx.strokeStyle = '#3a443b';
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(x - rx * 0.45, y + ry * 0.05);
            ctx.lineTo(x + rx * 0.1, y - ry * 0.2);
            ctx.lineTo(x + rx * 0.4, y + ry * 0.1);
            ctx.stroke();
            ctx.restore();
        }

        // Wildflower specks: white, butter-yellow, blush and a little mauve.
        const flowerColors = ['#f5efc9', '#f2dc78', '#edd2cb', '#cabfe4'];
        for (let i = 0; i < 92; i++) {
            const color = flowerColors[i % flowerColors.length];
            drawWrappedCircle(
                ctx, rng() * size, rng() * size, 0.85 + rng() * 0.85, size, size,
                color, 0.55 + rng() * 0.3
            );
        }

        const speckColors = ['#31481f', '#eae6c0', '#7f9456', '#5c7539'];
        for (let i = 0; i < 260; i++) {
            ctx.save();
            ctx.globalAlpha = 0.12 + rng() * 0.18;
            ctx.fillStyle = speckColors[Math.floor(rng() * speckColors.length)];
            const x = Math.floor(rng() * size);
            const y = Math.floor(rng() * size);
            const length = 1 + Math.floor(rng() * 3);
            if (rng() > 0.42) ctx.fillRect(x, y, length, 1);
            else ctx.fillRect(x, y, 1, length);
            ctx.restore();
        }

        const texture = new THREE.CanvasTexture(canvas);
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 2;
        return texture;
    }

    function makeCityGroundTexture(THREE, plan) {
        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const rng = makeRng((plan.seed ^ 0xc17a51) >>> 0);
        ctx.fillStyle = '#34373d';
        ctx.fillRect(0, 0, size, size);

        // Worn asphalt patches.
        const patchColors = ['#2d3036', '#3b3f46', '#30343a', '#42464d', '#292c31'];
        for (let i = 0; i < 36; i++) {
            drawWrappedCircle(
                ctx, rng() * size, rng() * size, 18 + rng() * 52, size, size,
                patchColors[Math.floor(rng() * patchColors.length)], 0.08 + rng() * 0.1
            );
        }

        // Sidewalk bands at the tile edges: each tile becomes one block face.
        const walk = 40;
        ctx.fillStyle = '#6f7278';
        ctx.fillRect(0, 0, size, walk);
        ctx.fillRect(0, size - walk, size, walk);
        ctx.fillRect(0, 0, walk, size);
        ctx.fillRect(size - walk, 0, walk, size);

        ctx.strokeStyle = 'rgba(235, 238, 242, 0.34)';
        ctx.lineWidth = 1.2;
        for (let i = 0; i <= 8; i++) {
            const offset = walk * 0.5 + i * ((size - walk) / 8);
            ctx.beginPath();
            ctx.moveTo(offset, 0);
            ctx.lineTo(offset, walk * 0.35);
            ctx.moveTo(offset, size - walk * 0.35);
            ctx.lineTo(offset, size);
            ctx.moveTo(0, offset);
            ctx.lineTo(walk * 0.35, offset);
            ctx.moveTo(size - walk * 0.35, offset);
            ctx.lineTo(size, offset);
            ctx.stroke();
        }

        // Paving joints along the sidewalk strips.
        for (let i = walk; i < size; i += 36) {
            ctx.beginPath();
            ctx.moveTo(i, 0);
            ctx.lineTo(i, walk);
            ctx.moveTo(i, size - walk);
            ctx.lineTo(i, size);
            ctx.moveTo(0, i);
            ctx.lineTo(walk, i);
            ctx.moveTo(size - walk, i);
            ctx.lineTo(size, i);
            ctx.stroke();
        }

        // Lane markings: two dashed centre lines crossing the block.
        ctx.strokeStyle = 'rgba(240, 214, 120, 0.72)';
        ctx.lineWidth = 3;
        ctx.setLineDash([18, 16]);
        ctx.beginPath();
        ctx.moveTo(size / 2, walk + 10);
        ctx.lineTo(size / 2, size - walk - 10);
        ctx.moveTo(walk + 10, size / 2);
        ctx.lineTo(size - walk - 10, size / 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Crosswalk bars on the south approach.
        ctx.fillStyle = 'rgba(236, 239, 243, 0.55)';
        for (let i = 0; i < 5; i++) {
            ctx.fillRect(walk + 14 + i * 22, size - 74, 12, 30);
        }

        // Manholes, drains and tar seams.
        for (let i = 0; i < 5; i++) {
            drawWrappedCircle(ctx, rng() * size, rng() * size, 5 + rng() * 3, size, size,
                '#25282d', 0.8);
            drawWrappedCircle(ctx, rng() * size, rng() * size, 3 + rng() * 2, size, size,
                '#4a4e55', 0.4);
        }
        ctx.strokeStyle = 'rgba(20, 21, 24, 0.55)';
        ctx.lineWidth = 1;
        for (let i = 0; i < 14; i++) {
            const x = walk + rng() * (size - walk * 2);
            const y = walk + rng() * (size - walk * 2);
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + (rng() - 0.5) * 40, y + (rng() - 0.5) * 40);
            ctx.stroke();
        }

        const texture = new THREE.CanvasTexture(canvas);
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 2;
        return texture;
    }

    function makeGroundTexture(THREE, plan) {
        if (plan.biomeId === 'city-grid') return makeCityGroundTexture(THREE, plan);
        if (plan.biomeId === 'sunstone-canyon') return makeSunstoneGroundTexture(THREE, plan);
        if (plan.biomeId === 'frostspire') return makeFrostspireGroundTexture(THREE, plan);
        if (plan.biomeId === 'highland-meadows') return makeHighlandGroundTexture(THREE, plan);
        return makeVerdantGroundTexture(THREE, plan);
    }

    function buildGround(THREE, plan) {
        const { width, height } = plan.world;
        const geometry = new THREE.PlaneGeometry(width, height, 28, 28);
        geometry.rotateX(-Math.PI / 2);
        geometry.translate(width / 2, 0, height / 2);

        const position = geometry.attributes.position;
        const colors = [];
        const cityGround = plan.biomeId === 'city-grid';
        for (let i = 0; i < position.count; i++) {
            const x = position.getX(i) / width;
            const z = position.getZ(i) / height;
            const value = clamp(
                0.92 + 0.05 * Math.sin(x * 9.5 + z * 4.1) + 0.035 * Math.sin(z * 12.7 - x * 2.9) +
                0.025 * Math.cos((x + z) * 17.3),
                0.8, 1.0
            );
            if (cityGround) colors.push(value * 0.96, value * 0.98, value * 1.04);
            else colors.push(value * 1.02, value, value * 0.94);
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

    function makeVerdantHorizonTexture(THREE, plan) {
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

    function makeSunstoneHorizonTexture(THREE, plan) {
        const width = 1024;
        const height = 256;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const atmosphere = plan.atmosphere || {};
        const skyTop = cssHex(atmosphere.background != null ? atmosphere.background : 0x9dc8d2);
        const gradient = ctx.createLinearGradient(0, 0, 0, height);
        gradient.addColorStop(0, skyTop);
        gradient.addColorStop(0.36, '#a6d0d7');
        gradient.addColorStop(0.48, '#c2dcd8');
        gradient.addColorStop(0.52, '#e8d3af');
        gradient.addColorStop(0.56, '#efc28e');
        gradient.addColorStop(0.60, '#d79f70');
        gradient.addColorStop(0.65, '#ad7657');
        gradient.addColorStop(1, '#4b3028');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, width, height);

        const rng = makeRng((plan.seed ^ 0x5a17c0de) >>> 0);

        // Pale low sun with an ochre halo in the turquoise sky.
        const sunX = 318;
        const sunY = 88;
        const glow = ctx.createRadialGradient(sunX, sunY, 5, sunX, sunY, 190);
        glow.addColorStop(0, 'rgba(255, 232, 170, 0.55)');
        glow.addColorStop(0.28, 'rgba(255, 216, 142, 0.24)');
        glow.addColorStop(1, 'rgba(255, 205, 124, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(sunX - 210, sunY - 210, 420, 430);
        ctx.save();
        ctx.fillStyle = 'rgba(255, 229, 165, 0.86)';
        ctx.beginPath();
        ctx.arc(sunX, sunY, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        for (let i = 0; i < 7; i++) {
            const cx = rng() * width;
            const cy = 30 + rng() * 56;
            const rx = 46 + rng() * 110;
            const ry = 2.5 + rng() * 5;
            const alpha = 0.10 + rng() * 0.12;
            wrappedFeature(ctx, width, cx, (offsetX) => {
                ctx.save();
                ctx.globalAlpha = alpha;
                ctx.fillStyle = '#fff0d1';
                ctx.beginPath();
                ctx.ellipse(offsetX, cy, rx, ry, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            });
        }

        function drawMesa(cx, baseY, mesaWidth, mesaHeight, bodyColor, capColor) {
            const topY = baseY - mesaHeight;
            wrappedFeature(ctx, width, cx, (offsetX) => {
                ctx.fillStyle = bodyColor;
                ctx.beginPath();
                ctx.moveTo(offsetX - mesaWidth * 0.5, baseY);
                ctx.lineTo(offsetX - mesaWidth * 0.43, baseY - mesaHeight * 0.26);
                ctx.lineTo(offsetX - mesaWidth * 0.34, baseY - mesaHeight * 0.46);
                ctx.lineTo(offsetX - mesaWidth * 0.28, baseY - mesaHeight * 0.72);
                ctx.lineTo(offsetX - mesaWidth * 0.27, topY);
                ctx.lineTo(offsetX + mesaWidth * 0.17, topY);
                ctx.lineTo(offsetX + mesaWidth * 0.20, baseY - mesaHeight * 0.66);
                ctx.lineTo(offsetX + mesaWidth * 0.31, baseY - mesaHeight * 0.43);
                ctx.lineTo(offsetX + mesaWidth * 0.39, baseY - mesaHeight * 0.22);
                ctx.lineTo(offsetX + mesaWidth * 0.5, baseY);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = capColor;
                ctx.beginPath();
                ctx.moveTo(offsetX - mesaWidth * 0.265, topY + 1);
                ctx.lineTo(offsetX + mesaWidth * 0.165, topY + 1);
                ctx.lineTo(offsetX + mesaWidth * 0.19, topY + mesaHeight * 0.14);
                ctx.lineTo(offsetX - mesaWidth * 0.29, topY + mesaHeight * 0.14);
                ctx.closePath();
                ctx.fill();
                ctx.save();
                ctx.globalAlpha = 0.18;
                ctx.fillStyle = '#2f1e18';
                ctx.fillRect(offsetX - mesaWidth * 0.28, topY + mesaHeight * 0.28, mesaWidth * 0.49, 2);
                ctx.restore();
            });
        }

        // Far mesas, half dissolved in afternoon dust.
        for (let i = 0; i < 5; i++) {
            drawMesa(
                rng() * width, 143 + rng() * 5, 130 + rng() * 130, 20 + rng() * 22,
                'rgba(186, 132, 101, 0.54)', 'rgba(202, 147, 111, 0.6)'
            );
        }

        // Distant natural arch/ruin silhouette.
        const archColor = 'rgba(154, 103, 78, 0.78)';
        wrappedFeature(ctx, width, 632, (offsetX) => {
            ctx.fillStyle = archColor;
            ctx.fillRect(offsetX - 25, 112, 7, 41);
            ctx.fillRect(offsetX + 18, 116, 7, 37);
            ctx.beginPath();
            ctx.moveTo(offsetX - 28, 117);
            ctx.quadraticCurveTo(offsetX - 8, 88, offsetX + 9, 99);
            ctx.quadraticCurveTo(offsetX + 17, 104, offsetX + 24, 109);
            ctx.lineTo(offsetX + 24, 116);
            ctx.quadraticCurveTo(offsetX + 11, 103, offsetX - 3, 99);
            ctx.quadraticCurveTo(offsetX - 15, 96, offsetX - 28, 124);
            ctx.closePath();
            ctx.fill();
        });

        // Mid-distance canyon rim.
        ctx.fillStyle = 'rgba(147, 93, 68, 0.86)';
        periodicSilhouette(ctx, width, height, 152, [
            { amp: 9, cycles: 3, phase: 0.7 },
            { amp: 5, cycles: 8, phase: 2.1 },
            { amp: 2, cycles: 19, phase: 0.4 }
        ]);

        // Buttes standing above the mid rim.
        for (let i = 0; i < 4; i++) {
            drawMesa(
                rng() * width, 158 + rng() * 4, 68 + rng() * 86, 26 + rng() * 30,
                'rgba(134, 82, 60, 0.94)', 'rgba(158, 103, 75, 0.96)'
            );
        }

        // Near rim and fallen rock teeth.
        ctx.fillStyle = 'rgba(86, 54, 43, 0.98)';
        periodicSilhouette(ctx, width, height, 168, [
            { amp: 6, cycles: 4, phase: 0.2 },
            { amp: 4, cycles: 11, phase: 1.5 },
            { amp: 2, cycles: 27, phase: 2.3 }
        ]);
        for (let i = 0; i < 32; i++) {
            const x = rng() * width;
            const baseY = 168 + rng() * 4;
            const rockW = 5 + rng() * 13;
            const rockH = 5 + rng() * 17;
            wrappedFeature(ctx, width, x, (offsetX) => {
                ctx.fillStyle = i % 2 === 0 ? 'rgba(103, 64, 48, 0.97)' : 'rgba(74, 47, 38, 0.98)';
                ctx.beginPath();
                ctx.moveTo(offsetX - rockW / 2, baseY);
                ctx.lineTo(offsetX - rockW * 0.18, baseY - rockH);
                ctx.lineTo(offsetX + rockW * 0.24, baseY - rockH * 0.82);
                ctx.lineTo(offsetX + rockW / 2, baseY);
                ctx.closePath();
                ctx.fill();
            });
        }

        // Warm dust haze so the horizon melts into the scene fog.
        const haze = ctx.createLinearGradient(0, 166, 0, height);
        haze.addColorStop(0, 'rgba(80, 50, 40, 0)');
        haze.addColorStop(0.42, 'rgba(80, 50, 40, 0.78)');
        haze.addColorStop(1, 'rgba(66, 41, 34, 0.98)');
        ctx.fillStyle = haze;
        ctx.fillRect(0, 166, width, height - 166);

        const texture = new THREE.CanvasTexture(canvas);
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.ClampToEdgeWrapping;
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 2;
        return texture;
    }

    function makeFrostspireHorizonTexture(THREE, plan) {
        const width = 1024;
        const height = 256;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const atmosphere = plan.atmosphere || {};
        const skyTop = cssHex(atmosphere.background != null ? atmosphere.background : 0x8199b7);
        const gradient = ctx.createLinearGradient(0, 0, 0, height);
        gradient.addColorStop(0, skyTop);
        gradient.addColorStop(0.28, '#9bb3ce');
        gradient.addColorStop(0.44, '#bfd0de');
        gradient.addColorStop(0.54, '#d9e5ec');
        gradient.addColorStop(0.62, '#b8cad8');
        gradient.addColorStop(0.72, '#879aad');
        gradient.addColorStop(1, '#35434f');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, width, height);

        const rng = makeRng((plan.seed ^ 0x2f0517e) >>> 0);

        // Cold stars high above the glacier.
        for (let i = 0; i < 70; i++) {
            const x = rng() * width;
            const y = 8 + rng() * 88;
            const radius = 0.35 + rng() * 0.8;
            ctx.save();
            ctx.globalAlpha = 0.18 + rng() * 0.46;
            ctx.fillStyle = i % 4 === 0 ? '#e7f3ff' : '#c6dcf4';
            ctx.beginPath();
            ctx.arc(x, y, radius, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // Aurora ribbons. Long periodic curves keep the horizon seamless.
        function drawAuroraBand(baseY, amplitude, cycles, phase, topColor, midColor, bottomColor, lineWidth) {
            ctx.save();
            ctx.globalCompositeOperation = 'screen';
            ctx.lineCap = 'round';
            const bandGradient = ctx.createLinearGradient(0, baseY - 46, 0, baseY + 46);
            bandGradient.addColorStop(0, topColor);
            bandGradient.addColorStop(0.35, midColor);
            bandGradient.addColorStop(0.65, midColor);
            bandGradient.addColorStop(1, bottomColor);
            ctx.strokeStyle = bandGradient;
            for (let pass = 0; pass < 3; pass++) {
                ctx.globalAlpha = pass === 0 ? 0.28 : (pass === 1 ? 0.5 : 0.72);
                ctx.lineWidth = lineWidth * [1.9, 1.15, 0.45][pass];
                ctx.beginPath();
                for (let x = -16; x <= width + 16; x += 8) {
                    const y = baseY +
                        Math.sin((Math.PI * 2 * cycles * x) / width + phase) * amplitude +
                        Math.sin((Math.PI * 2 * (cycles + 1) * x) / width + phase * 1.7) * amplitude * 0.35;
                    if (x === -16) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                }
                ctx.stroke();
            }
            ctx.restore();
        }
        drawAuroraBand(
            64, 26, 2, 0.35,
            'rgba(126, 255, 205, 0)', 'rgba(126, 255, 205, 0.52)', 'rgba(126, 255, 205, 0)',
            15
        );
        drawAuroraBand(
            90, 18, 3, 1.35,
            'rgba(185, 152, 255, 0)', 'rgba(185, 152, 255, 0.42)', 'rgba(185, 152, 255, 0)',
            12
        );
        drawAuroraBand(
            48, 16, 4, 2.2,
            'rgba(128, 202, 255, 0)', 'rgba(128, 202, 255, 0.34)', 'rgba(128, 202, 255, 0)',
            9
        );

        function drawPeak(cx, baseY, peakWidth, peakHeight, bodyColor, snowColor) {
            wrappedFeature(ctx, width, cx, (offsetX) => {
                ctx.fillStyle = bodyColor;
                ctx.beginPath();
                ctx.moveTo(offsetX - peakWidth / 2, baseY);
                ctx.lineTo(offsetX - peakWidth * 0.14, baseY - peakHeight);
                ctx.lineTo(offsetX + peakWidth * 0.04, baseY - peakHeight * 0.73);
                ctx.lineTo(offsetX + peakWidth * 0.18, baseY - peakHeight * 0.89);
                ctx.lineTo(offsetX + peakWidth * 0.32, baseY - peakHeight * 0.55);
                ctx.lineTo(offsetX + peakWidth / 2, baseY);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = snowColor;
                ctx.beginPath();
                ctx.moveTo(offsetX - peakWidth * 0.14, baseY - peakHeight);
                ctx.lineTo(offsetX - peakWidth * 0.24, baseY - peakHeight * 0.7);
                ctx.lineTo(offsetX - peakWidth * 0.08, baseY - peakHeight * 0.78);
                ctx.lineTo(offsetX + peakWidth * 0.04, baseY - peakHeight * 0.73);
                ctx.lineTo(offsetX + peakWidth * 0.18, baseY - peakHeight * 0.89);
                ctx.lineTo(offsetX + peakWidth * 0.12, baseY - peakHeight * 0.7);
                ctx.closePath();
                ctx.fill();
            });
        }

        // Far ice peaks in three hazy groups.
        const farPeaks = [
            [86, 144, 176, 62], [254, 147, 142, 50], [438, 143, 196, 78],
            [622, 146, 158, 56], [782, 144, 174, 68], [954, 147, 150, 54]
        ];
        farPeaks.forEach((spec) => {
            drawPeak(spec[0], spec[1], spec[2], spec[3], 'rgba(151, 168, 188, 0.6)', 'rgba(206, 221, 233, 0.78)');
        });

        // Mid-distance peaks.
        const midPeaks = [
            [150, 155, 160, 58], [356, 156, 146, 46], [592, 154, 184, 66], [868, 156, 158, 52]
        ];
        midPeaks.forEach((spec) => {
            drawPeak(spec[0], spec[1], spec[2], spec[3], 'rgba(108, 127, 149, 0.9)', 'rgba(190, 207, 222, 0.92)');
        });

        // A low glacier wall running the width of the horizon.
        ctx.fillStyle = 'rgba(181, 201, 216, 0.94)';
        periodicSilhouette(ctx, width, height, 157, [
            { amp: 3.5, cycles: 3, phase: 0.9 },
            { amp: 2.5, cycles: 8, phase: 1.7 },
            { amp: 1.2, cycles: 19, phase: 0.5 }
        ]);
        ctx.save();
        ctx.globalAlpha = 0.32;
        ctx.strokeStyle = '#5f7f98';
        for (let i = 0; i < 24; i++) {
            const x = rng() * width;
            const depth = 12 + rng() * 18;
            ctx.lineWidth = 0.8 + rng() * 1.1;
            ctx.beginPath();
            ctx.moveTo(x, 151 + rng() * 5);
            ctx.lineTo(x + (rng() - 0.5) * 10, 151 + depth);
            ctx.stroke();
        }
        ctx.restore();

        // Near snow-covered ridge.
        ctx.fillStyle = 'rgba(75, 92, 111, 0.98)';
        periodicSilhouette(ctx, width, height, 169, [
            { amp: 5, cycles: 4, phase: 0.3 },
            { amp: 3.5, cycles: 11, phase: 1.2 },
            { amp: 1.6, cycles: 27, phase: 2.4 }
        ]);

        const nearSnow = [
            [92, 166, 100, 20], [330, 168, 128, 26], [564, 167, 96, 17],
            [760, 168, 120, 23], [954, 166, 88, 18]
        ];
        nearSnow.forEach((spec) => {
            drawPeak(spec[0], spec[1], spec[2], spec[3], 'rgba(86, 104, 124, 0.96)', 'rgba(213, 226, 236, 0.94)');
        });

        // Cold mist so the bottom blends into the scene fog.
        const haze = ctx.createLinearGradient(0, 164, 0, height);
        haze.addColorStop(0, 'rgba(49, 63, 78, 0)');
        haze.addColorStop(0.45, 'rgba(49, 63, 78, 0.78)');
        haze.addColorStop(1, 'rgba(35, 47, 60, 0.98)');
        ctx.fillStyle = haze;
        ctx.fillRect(0, 164, width, height - 164);

        const texture = new THREE.CanvasTexture(canvas);
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.ClampToEdgeWrapping;
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 2;
        return texture;
    }

    function makeHighlandHorizonTexture(THREE, plan) {
        const width = 1024;
        const height = 256;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const atmosphere = plan.atmosphere || {};
        const skyTop = cssHex(atmosphere.background != null ? atmosphere.background : 0x8fc7e6);
        const gradient = ctx.createLinearGradient(0, 0, 0, height);
        gradient.addColorStop(0, skyTop);
        gradient.addColorStop(0.32, '#a8d4ea');
        gradient.addColorStop(0.48, '#cae3e9');
        gradient.addColorStop(0.56, '#e5ead4');
        gradient.addColorStop(0.62, '#bbd0a2');
        gradient.addColorStop(0.72, '#86a878');
        gradient.addColorStop(1, '#3d5838');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, width, height);

        const rng = makeRng((plan.seed ^ 0x68696768) >>> 0);

        // A bright late-morning sun above the cloud bank.
        const sunX = 766;
        const sunY = 56;
        const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 170);
        glow.addColorStop(0, 'rgba(255, 250, 222, 0.55)');
        glow.addColorStop(0.35, 'rgba(255, 244, 206, 0.22)');
        glow.addColorStop(1, 'rgba(255, 244, 206, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(sunX - 185, sunY - 185, 370, 370);
        ctx.save();
        ctx.fillStyle = 'rgba(255, 250, 225, 0.92)';
        ctx.beginPath();
        ctx.arc(sunX, sunY, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        function drawCloud(cx, cy, scale, alpha) {
            wrappedFeature(ctx, width, cx, (offsetX) => {
                ctx.save();
                ctx.globalAlpha = alpha;
                ctx.fillStyle = '#ffffff';
                const puffs = [
                    [-44, 5, 22], [-23, -4, 28], [2, -8, 33],
                    [28, -3, 25], [51, 6, 17]
                ];
                puffs.forEach((puff) => {
                    ctx.beginPath();
                    ctx.ellipse(
                        offsetX + puff[0] * scale, cy + puff[1] * scale,
                        puff[2] * scale * 1.5, puff[2] * scale * 0.82, 0, 0, Math.PI * 2
                    );
                    ctx.fill();
                });
                ctx.restore();
            });
        }
        for (let i = 0; i < 6; i++) {
            drawCloud(rng() * width, 22 + rng() * 58, 0.62 + rng() * 0.68, 0.52 + rng() * 0.26);
        }

        // Far blue-green downs.
        ctx.fillStyle = 'rgba(132, 162, 150, 0.68)';
        periodicSilhouette(ctx, width, height, 140, [
            { amp: 10, cycles: 2, phase: 0.4 },
            { amp: 5, cycles: 5, phase: 1.8 },
            { amp: 2, cycles: 12, phase: 0.9 }
        ]);

        // Middle distance rolling pasture.
        ctx.fillStyle = 'rgba(98, 133, 82, 0.92)';
        periodicSilhouette(ctx, width, height, 153, [
            { amp: 13, cycles: 3, phase: 1.1 },
            { amp: 6, cycles: 7, phase: 0.2 },
            { amp: 2.5, cycles: 16, phase: 2.1 }
        ]);

        function drawCrag(cx, baseY, cragWidth, cragHeight, bodyColor, litColor) {
            wrappedFeature(ctx, width, cx, (offsetX) => {
                ctx.fillStyle = bodyColor;
                ctx.beginPath();
                ctx.moveTo(offsetX - cragWidth * 0.5, baseY);
                ctx.lineTo(offsetX - cragWidth * 0.38, baseY - cragHeight * 0.3);
                ctx.lineTo(offsetX - cragWidth * 0.33, baseY - cragHeight * 0.54);
                ctx.lineTo(offsetX - cragWidth * 0.2, baseY - cragHeight * 0.72);
                ctx.lineTo(offsetX - cragWidth * 0.1, baseY - cragHeight);
                ctx.lineTo(offsetX + cragWidth * 0.03, baseY - cragHeight * 0.83);
                ctx.lineTo(offsetX + cragWidth * 0.14, baseY - cragHeight * 0.9);
                ctx.lineTo(offsetX + cragWidth * 0.27, baseY - cragHeight * 0.58);
                ctx.lineTo(offsetX + cragWidth * 0.4, baseY - cragHeight * 0.34);
                ctx.lineTo(offsetX + cragWidth * 0.5, baseY);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = litColor;
                ctx.beginPath();
                ctx.moveTo(offsetX - cragWidth * 0.2, baseY - cragHeight * 0.72);
                ctx.lineTo(offsetX - cragWidth * 0.1, baseY - cragHeight);
                ctx.lineTo(offsetX + cragWidth * 0.03, baseY - cragHeight * 0.83);
                ctx.lineTo(offsetX + cragWidth * 0.14, baseY - cragHeight * 0.9);
                ctx.lineTo(offsetX + cragWidth * 0.09, baseY - cragHeight * 0.65);
                ctx.lineTo(offsetX - cragWidth * 0.05, baseY - cragHeight * 0.7);
                ctx.closePath();
                ctx.fill();
                ctx.save();
                ctx.globalAlpha = 0.22;
                ctx.fillStyle = '#26352a';
                ctx.fillRect(offsetX - cragWidth * 0.28, baseY - cragHeight * 0.4, cragWidth * 0.5, 2);
                ctx.fillRect(offsetX - cragWidth * 0.12, baseY - cragHeight * 0.57, cragWidth * 0.44, 1.5);
                ctx.restore();
            });
        }
        drawCrag(164, 174, 120, 56, 'rgba(141, 152, 136, 0.95)', 'rgba(173, 182, 162, 0.95)');
        drawCrag(542, 175, 148, 66, 'rgba(135, 146, 131, 0.96)', 'rgba(168, 178, 157, 0.95)');
        drawCrag(878, 173, 106, 48, 'rgba(143, 154, 138, 0.95)', 'rgba(176, 185, 165, 0.95)');

        // Tree clumps and hedgerows along the middle ridge.
        for (let i = 0; i < 46; i++) {
            const cx = rng() * width;
            const cy = 148 + rng() * 10;
            const radius = 3 + rng() * 4;
            wrappedFeature(ctx, width, cx, (offsetX) => {
                ctx.fillStyle = i % 3 === 0 ? 'rgba(54, 85, 53, 0.95)' : 'rgba(63, 96, 60, 0.95)';
                for (let blob = 0; blob < 3; blob++) {
                    ctx.beginPath();
                    ctx.arc(
                        offsetX + (blob - 1) * radius * 0.9,
                        cy - (blob === 1 ? radius * 0.45 : 0),
                        radius * (blob === 1 ? 1 : 0.8),
                        0, Math.PI * 2
                    );
                    ctx.fill();
                }
            });
        }

        // Near green hills.
        ctx.fillStyle = 'rgba(72, 103, 58, 0.97)';
        periodicSilhouette(ctx, width, height, 166, [
            { amp: 8, cycles: 4, phase: 0.5 },
            { amp: 4, cycles: 9, phase: 1.7 },
            { amp: 2, cycles: 21, phase: 2.6 }
        ]);

        // Warm green haze so the horizon melts into the scene fog.
        const haze = ctx.createLinearGradient(0, 165, 0, height);
        haze.addColorStop(0, 'rgba(47, 73, 44, 0)');
        haze.addColorStop(0.45, 'rgba(47, 73, 44, 0.78)');
        haze.addColorStop(1, 'rgba(32, 53, 32, 0.98)');
        ctx.fillStyle = haze;
        ctx.fillRect(0, 165, width, height - 165);

        const texture = new THREE.CanvasTexture(canvas);
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.ClampToEdgeWrapping;
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 2;
        return texture;
    }

    function makeCityHorizonTexture(THREE, plan) {
        const width = 1024;
        const height = 256;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const atmosphere = plan.atmosphere || {};
        const skyTop = cssHex(atmosphere.background != null ? atmosphere.background : 0x8fb7d6);
        const gradient = ctx.createLinearGradient(0, 0, 0, height);
        gradient.addColorStop(0, skyTop);
        gradient.addColorStop(0.34, '#a9c9df');
        gradient.addColorStop(0.52, '#d9e0dd');
        gradient.addColorStop(0.64, '#efd7b2');
        gradient.addColorStop(1, '#8d8478');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, width, height);

        const rng = makeRng((plan.seed ^ 0xc17c17) >>> 0);

        // Low sun behind the skyline.
        const sunX = 742;
        const sunY = 62;
        const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 190);
        glow.addColorStop(0, 'rgba(255, 244, 207, 0.62)');
        glow.addColorStop(0.32, 'rgba(255, 229, 175, 0.25)');
        glow.addColorStop(1, 'rgba(255, 229, 175, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(sunX - 200, sunY - 200, 400, 400);
        ctx.fillStyle = 'rgba(255, 249, 226, 0.9)';
        ctx.beginPath();
        ctx.arc(sunX, sunY, 12, 0, Math.PI * 2);
        ctx.fill();

        function drawCloud(cx, cy, scale, alpha) {
            wrappedFeature(ctx, width, cx, (offsetX) => {
                ctx.save();
                ctx.globalAlpha = alpha;
                ctx.fillStyle = '#fbf6ec';
                [[-42, 5, 18], [-21, -4, 24], [2, -8, 28], [25, -3, 21], [46, 6, 14]]
                    .forEach((puff) => {
                        ctx.beginPath();
                        ctx.ellipse(
                            offsetX + puff[0] * scale, cy + puff[1] * scale,
                            puff[2] * scale * 1.5, puff[2] * scale * 0.8, 0, 0, Math.PI * 2
                        );
                        ctx.fill();
                    });
                ctx.restore();
            });
        }
        for (let i = 0; i < 5; i++) {
            drawCloud(rng() * width, 18 + rng() * 54, 0.6 + rng() * 0.7, 0.4 + rng() * 0.25);
        }

        function drawBuilding(cx, buildingWidth, buildingHeight, baseY, bodyColor, roofColor, windowColor, alpha, seedOffset) {
            const local = makeRng((Math.floor(cx * 1000) + seedOffset) >>> 0);
            const rows = Math.max(2, Math.floor(buildingHeight / 16));
            const cols = Math.max(2, Math.floor(buildingWidth / 13));
            wrappedFeature(ctx, width, cx, (offsetX) => {
                ctx.save();
                ctx.globalAlpha = alpha;
                ctx.fillStyle = bodyColor;
                ctx.fillRect(offsetX - buildingWidth / 2, baseY - buildingHeight, buildingWidth, buildingHeight);

                // Stepped roofline.
                ctx.fillStyle = roofColor;
                ctx.fillRect(offsetX - buildingWidth / 2 - 2, baseY - buildingHeight - 4, buildingWidth + 4, 5);
                if (local() > 0.55) {
                    const stepWidth = buildingWidth * (0.28 + local() * 0.3);
                    ctx.fillRect(offsetX - stepWidth / 2, baseY - buildingHeight - 13, stepWidth, 10);
                }

                // Lit and dark windows.
                for (let row = 0; row < rows; row++) {
                    for (let col = 0; col < cols; col++) {
                        const wx = offsetX - buildingWidth / 2 + 4 + col * ((buildingWidth - 8) / cols);
                        const wy = baseY - buildingHeight + 5 + row * ((buildingHeight - 9) / rows);
                        ctx.fillStyle = local() < 0.24 ? windowColor : 'rgba(20, 30, 39, 0.6)';
                        ctx.fillRect(wx, wy, 3.2, 4.6);
                    }
                }

                if (local() > 0.68) {
                    ctx.fillStyle = roofColor;
                    ctx.fillRect(offsetX + buildingWidth * 0.24, baseY - buildingHeight - 30, 2, 26);
                    ctx.fillRect(offsetX + buildingWidth * 0.24 - 4, baseY - buildingHeight - 25, 10, 2);
                }
                if (local() > 0.72 && buildingWidth > 30) {
                    ctx.fillStyle = 'rgba(92, 67, 48, 0.9)';
                    ctx.fillRect(offsetX - buildingWidth * 0.2, baseY - buildingHeight - 20, 12, 14);
                    ctx.fillStyle = 'rgba(60, 44, 32, 0.9)';
                    ctx.fillRect(offsetX - buildingWidth * 0.2 - 2, baseY - buildingHeight - 22, 16, 3);
                }
                ctx.restore();
            });
        }

        // Far layer: pale towers.
        for (let i = 0; i < 15; i++) {
            drawBuilding(
                rng() * width, 32 + rng() * 42, 42 + rng() * 64, 182,
                'rgba(126, 143, 153, 0.72)', 'rgba(110, 127, 138, 0.8)',
                'rgba(255, 226, 160, 0.8)', 0.55, i * 17
            );
        }

        // Mid layer: denser blocks.
        for (let i = 0; i < 13; i++) {
            drawBuilding(
                rng() * width, 40 + rng() * 55, 55 + rng() * 86, 201,
                'rgba(66, 80, 92, 0.9)', 'rgba(49, 62, 73, 0.95)',
                'rgba(255, 214, 132, 0.95)', 0.82, 500 + i * 31
            );
        }

        // Near layer: darker street frontage.
        for (let i = 0; i < 11; i++) {
            drawBuilding(
                rng() * width, 50 + rng() * 60, 34 + rng() * 54, 228,
                'rgba(40, 47, 55, 0.98)', 'rgba(27, 33, 40, 0.98)',
                'rgba(255, 198, 105, 0.95)', 0.95, 900 + i * 43
            );
        }

        // Warm haze where the city meets the scene fog.
        const haze = ctx.createLinearGradient(0, 196, 0, height);
        haze.addColorStop(0, 'rgba(111, 100, 86, 0)');
        haze.addColorStop(0.5, 'rgba(111, 100, 86, 0.35)');
        haze.addColorStop(1, 'rgba(88, 82, 74, 0.72)');
        ctx.fillStyle = haze;
        ctx.fillRect(0, 196, width, height - 196);

        const texture = new THREE.CanvasTexture(canvas);
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.ClampToEdgeWrapping;
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 2;
        return texture;
    }

    function makeHorizonTexture(THREE, plan) {
        if (plan.biomeId === 'city-grid') return makeCityHorizonTexture(THREE, plan);
        if (plan.biomeId === 'sunstone-canyon') return makeSunstoneHorizonTexture(THREE, plan);
        if (plan.biomeId === 'frostspire') return makeFrostspireHorizonTexture(THREE, plan);
        if (plan.biomeId === 'highland-meadows') return makeHighlandHorizonTexture(THREE, plan);
        return makeVerdantHorizonTexture(THREE, plan);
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
        const dust = plan.ambientId === 'dust-motes';
        const snow = plan.ambientId === 'snow-motes';
        const pollen = plan.ambientId === 'pollen-motes';
        const baseX = new Float32Array(AMBIENT_COUNT);
        const baseZ = new Float32Array(AMBIENT_COUNT);
        const baseY = new Float32Array(AMBIENT_COUNT);
        const phase = new Float32Array(AMBIENT_COUNT);
        const positions = new Float32Array(AMBIENT_COUNT * 3);
        for (let i = 0; i < AMBIENT_COUNT; i++) {
            baseX[i] = rng() * AMBIENT_SPAN_X;
            baseZ[i] = rng() * AMBIENT_SPAN_Z;
            baseY[i] = snow ? 18 + rng() * 282 : 24 + rng() * 225;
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
            color: snow ? 0xeaf6ff : (pollen ? 0xffefb4 : (dust ? 0xffdfa8 : 0xf6ecac)),
            size: snow ? 2.1 : (pollen ? 2.4 : (dust ? 2.2 : 2.6)),
            sizeAttenuation: true,
            transparent: true,
            opacity: snow ? 0.68 : (pollen ? 0.64 : (dust ? 0.58 : 0.72)),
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
            motion: snow ? 'snow' : 'float',
            fallSpeed: snow ? 24 : 0,
            topY: snow ? 300 : 0,
            bottomY: snow ? 18 : 0,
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
        if (plan.ambientId === 'leaf-motes' || plan.ambientId === 'dust-motes' ||
            plan.ambientId === 'snow-motes' || plan.ambientId === 'pollen-motes') {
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
