/**
 * BiomeRegistry — declarative definitions for the 3D environment layer.
 *
 * A biome is a visual kit, never a layout. It says what barriers, ground,
 * landmarks, horizon and atmosphere exist; the map generator still decides
 * where the walls are. Theme aliases here are deliberately conservative:
 * only themes with a real kit resolve. Everything else stays on the legacy
 * 3D wall renderer until it has a kit of its own.
 */
(function () {
    const BIOMES = {
        'verdant-ruins': {
            id: 'verdant-ruins',
            label: 'Verdant Ruins',
            version: 1,
            aliases: ['verdant', 'verdant-ruins', 'forest', 'garden', 'overgrown'],
            barrierFamilies: {
                thin: [
                    { id: 'mossy-masonry', weight: 0.58 },
                    { id: 'hedge-ribbon', weight: 0.42 }
                ],
                block: [
                    { id: 'mossy-masonry', weight: 1 }
                ]
            },
            barrierHeights: {
                'mossy-masonry': { thin: [82, 96], block: [82, 96] },
                'hedge-ribbon': { thin: [76, 88], block: [80, 92] }
            },
            landmark: {
                id: 'great-tree',
                minCount: 2,
                maxCount: 3,
                preferredDistance: [220, 1100],
                preferredDistanceCenter: 480,
                spacing: 320
            },
            groundId: 'moss-and-flagstone',
            horizonId: 'verdant-ruins-horizon',
            ambientId: 'leaf-motes',
            atmosphere: {
                background: 0xacd4c3,
                fog: 0xacd4c3,
                fogNear: 620,
                fogFar: 1450,
                fogNearFirstPerson: 280,
                fogFarFirstPerson: 980
            }
        },
        'sunstone-canyon': {
            id: 'sunstone-canyon',
            label: 'Sunstone Canyon',
            version: 1,
            aliases: ['sunstone', 'sunstone-canyon', 'canyon', 'desert', 'sandstone', 'earth'],
            barrierFamilies: {
                thin: [
                    { id: 'sandstone-cliff', weight: 0.58 },
                    { id: 'sunbrick-ruin', weight: 0.42 }
                ],
                block: [
                    { id: 'sandstone-cliff', weight: 0.56 },
                    { id: 'sunbrick-ruin', weight: 0.44 }
                ]
            },
            barrierHeights: {
                'sandstone-cliff': { thin: [84, 106], block: [96, 128] },
                'sunbrick-ruin': { thin: [78, 94], block: [88, 110] }
            },
            landmark: {
                id: 'sun-arch',
                minCount: 2,
                maxCount: 3,
                preferredDistance: [240, 1100],
                preferredDistanceCenter: 480,
                spacing: 320
            },
            groundId: 'sunstone-sand',
            horizonId: 'sunstone-canyon-horizon',
            ambientId: 'dust-motes',
            atmosphere: {
                background: 0x9dc8d2,
                fog: 0xdfb280,
                fogNear: 620,
                fogFar: 1450,
                fogNearFirstPerson: 280,
                fogFarFirstPerson: 980
            }
        },
        'frostspire': {
            id: 'frostspire',
            label: 'Frostspire',
            version: 1,
            aliases: ['frostspire', 'frost', 'ice', 'icy', 'glacier', 'crystal', 'snow'],
            barrierFamilies: {
                thin: [
                    { id: 'frosted-masonry', weight: 0.56 },
                    { id: 'ice-crystal', weight: 0.44 }
                ],
                block: [
                    { id: 'frosted-masonry', weight: 0.54 },
                    { id: 'ice-crystal', weight: 0.46 }
                ]
            },
            barrierHeights: {
                'frosted-masonry': { thin: [84, 100], block: [88, 108] },
                'ice-crystal': { thin: [82, 98], block: [88, 112] }
            },
            landmark: {
                id: 'frost-spire',
                minCount: 2,
                maxCount: 3,
                preferredDistance: [220, 1100],
                preferredDistanceCenter: 480,
                spacing: 320
            },
            groundId: 'frosted-slate',
            horizonId: 'frostspire-horizon',
            ambientId: 'snow-motes',
            atmosphere: {
                background: 0x8199b7,
                fog: 0xb8c8d8,
                fogNear: 620,
                fogFar: 1450,
                fogNearFirstPerson: 280,
                fogFarFirstPerson: 980
            }
        },
        'highland-meadows': {
            id: 'highland-meadows',
            label: 'Highland Meadows',
            version: 1,
            aliases: [
                'highland', 'highlands', 'meadow', 'meadows', 'hill', 'hills',
                'green-hills', 'grassland', 'pasture', 'downs', 'stone'
            ],
            barrierFamilies: {
                thin: [
                    { id: 'grassy-hill', weight: 0.56 },
                    { id: 'limestone-cliff', weight: 0.44 }
                ],
                block: [
                    { id: 'grassy-hill', weight: 0.38 },
                    { id: 'limestone-cliff', weight: 0.62 }
                ]
            },
            barrierHeights: {
                'grassy-hill': { thin: [80, 96], block: [84, 102] },
                'limestone-cliff': { thin: [84, 102], block: [90, 116] }
            },
            landmark: {
                id: 'stone-circle',
                minCount: 2,
                maxCount: 3,
                preferredDistance: [220, 1100],
                preferredDistanceCenter: 480,
                spacing: 320
            },
            groundId: 'highland-meadow',
            horizonId: 'highland-meadows-horizon',
            ambientId: 'pollen-motes',
            atmosphere: {
                background: 0x85bcdf,
                fog: 0xb2cec7,
                fogNear: 620,
                fogFar: 1450,
                fogNearFirstPerson: 280,
                fogFarFirstPerson: 980
            }
        },
        'city-grid': {
            id: 'city-grid',
            label: 'City Grid',
            version: 1,
            aliases: [
                'city', 'city-grid', 'urban', 'town', 'street', 'streets',
                'downtown', 'metropolis', 'grid-city'
            ],
            barrierFamilies: {
                thin: [
                    { id: 'city-brick', weight: 0.58 },
                    { id: 'city-glass', weight: 0.42 }
                ],
                block: [
                    { id: 'city-brick', weight: 0.62 },
                    { id: 'city-glass', weight: 0.38 }
                ]
            },
            barrierHeights: {
                'city-brick': { thin: [86, 112], block: [100, 138] },
                'city-glass': { thin: [92, 120], block: [112, 152] }
            },
            landmark: {
                id: 'city-plaza',
                minCount: 2,
                maxCount: 3,
                preferredDistance: [220, 1100],
                preferredDistanceCenter: 480,
                spacing: 320
            },
            groundId: 'city-asphalt',
            horizonId: 'city-skyline',
            ambientId: 'dust-motes',
            atmosphere: {
                background: 0x8fb7d6,
                fog: 0xb9cbd9,
                fogNear: 620,
                fogFar: 1450,
                fogNearFirstPerson: 280,
                fogFarFirstPerson: 980
            }
        }
    };

    const ALIASES = Object.create(null);
    Object.keys(BIOMES).forEach((id) => {
        const biome = BIOMES[id];
        ALIASES[id] = id;
        (biome.aliases || []).forEach((alias) => {
            ALIASES[normalize(alias)] = id;
        });
    });

    function normalize(value) {
        return String(value == null ? '' : value).trim().toLowerCase().replace(/[\s_]+/g, '-');
    }

    /**
     * Resolve a biome id or known theme alias. Returns null when no kit exists
     * so callers can keep the legacy renderer as the explicit fallback.
     */
    function resolve(value) {
        const key = normalize(value);
        if (!key) return null;
        return ALIASES[key] || null;
    }

    function get(value) {
        const id = resolve(value);
        return id ? BIOMES[id] : null;
    }

    function ids() {
        return Object.keys(BIOMES);
    }

    function list() {
        return ids().map((id) => BIOMES[id]);
    }

    const BiomeRegistry = { resolve, get, ids, list };
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = BiomeRegistry;
    } else {
        window.BiomeRegistry = BiomeRegistry;
    }
})();
