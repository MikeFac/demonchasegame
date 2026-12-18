(function () {
    var Constants, WallGrid, MapGeneratorFactory;
    var MonsterManager, PlayerManager, BulletManager, CollectibleManager, GameConfig;
    var GameInputHandler, GameLifecycle, GamePlayerHandler;

    if (typeof module !== 'undefined' && module.exports) {
        Constants = require('./Constants');
        WallGrid = require('./WallGrid');
        MapGeneratorFactory = require('./map-generators');
        MonsterManager = require('./entities/MonsterManager');
        PlayerManager = require('./entities/PlayerManager');
        BulletManager = require('./entities/BulletManager');
        CollectibleManager = require('./entities/CollectibleManager');
        GameConfig = require('./GameConfig');
        GameInputHandler = require('./GameInputHandler');
        GameLifecycle = require('./GameLifecycle');
        GamePlayerHandler = require('./GamePlayerHandler');
    } else if (typeof window !== 'undefined') {
        Constants = window.Constants;
        WallGrid = window.WallGrid;
        MapGeneratorFactory = window.MapGeneratorFactory;
        MonsterManager = window.MonsterManager;
        PlayerManager = window.PlayerManager;
        BulletManager = window.BulletManager;
        CollectibleManager = window.CollectibleManager;
        GameConfig = window.GameConfig;
        GameInputHandler = window.GameInputHandler;
        GameLifecycle = window.GameLifecycle;
        GamePlayerHandler = window.GamePlayerHandler;
    }

    /**
     * Environment-agnostic game engine.
     * Core game loop and manager coordination.
     * Player handling delegated to GamePlayerHandler.
     * Input dispatch delegated to GameInputHandler.
     * Level transitions delegated to GameLifecycle.
     *
     * @param {Object} emitter - Abstract event emitter with .emit(event, data)
     * @param {Object} gameConfig - Optional game config (from GameConfig.createGameConfig)
     * @param {string} roomId - Optional room identifier
     */
    class GameEngine {
        constructor(emitter, gameConfig, roomId) {
            this.roomId = roomId || null;
            this.emitter = emitter;
            this.shouldRun = false;
            this.lastUpdateTime = Date.now();

            // Callbacks for per-player events (set by wrapper)
            this._sendToPlayer = {};
            this._playerIdToCode = {};
            this._codeToPlayerId = {};

            // Game Config
            this.gameConfig = gameConfig || GameConfig.createGameConfig('normal');
            this.constants = this.gameConfig.constants;
            this.levelData = this.gameConfig.levelData;

            // Generate dungeon maze
            this._generateMaze(this.levelData[1]?.mapStyle || this.gameConfig.mapStyle || 'classic');

            // Initial Game State
            this.gameState = {
                players: {},
                monsters: [],
                healingPoints: [],
                collectibles: [],
                connectedPlayers: 0,
                gameLevel: 1,
                terrainTheme: this.levelData[1].terrainTheme || 'stone',
                maxSpawns: this.levelData[1].maxMonsters,
                spawnsLeft: this.levelData[1].maxMonsters,
                monstersKilled: 0,
                monstersToKill: this.levelData[1].monstersToKill || 10
            };

            if (this.gameConfig.speedMultiplier) {
                this.gameState.speedMultiplier = this.gameConfig.speedMultiplier;
            }

            // Entity Managers
            this.collectibleManager = new CollectibleManager(this.gameState, this.wallGrid);
            this.monsterManager = new MonsterManager(
                this.gameState, this.emitter, this.levelData,
                this.wallGrid, this.gameConfig.monsterHealthMultiplier
            );
            this.monsterManager.configureSpawner({
                randomSpawnsEnabled: this.gameConfig.randomSpawnsEnabled,
                randomSpawnBudget: this.gameConfig.randomSpawnBudget
            });
            if (this.gameConfig.spawnRange &&
                Number.isFinite(this.gameConfig.spawnRange.min) &&
                Number.isFinite(this.gameConfig.spawnRange.max)) {
                this.monsterManager.spawnRange = {
                    min: this.gameConfig.spawnRange.min,
                    max: this.gameConfig.spawnRange.max,
                    forwardOnly: this.gameConfig.spawnRange.forwardOnly === true
                };
            }
            this.monsterManager.collectibleManager = this.collectibleManager;
            this.playerManager = new PlayerManager(this.gameState, this.emitter, this.wallGrid, this.gameConfig);
            this.bulletManager = new BulletManager(this.emitter, this.monsterManager, this.wallGrid, this.gameState);

            // Spawn initial healing points
            var initialHealingCount = this._getHealingPointCapForLevel(1);
            for (var i = 0; i < initialHealingCount; i++) {
                this._spawnHealingPoint();
            }
            if (Array.isArray(this.gameConfig.fixedMonsters) && this.gameConfig.fixedMonsters.length > 0) {
                this.monsterManager.spawnFixedMonsters(this.gameConfig.fixedMonsters);
            }
            if (!this.gameConfig.disableLevelBoss) {
                this.monsterManager.spawnLevelBoss();
            }

            // Internal state
            this._levelAdvancing = false;
            this._gameEnded = false;
            this._disconnectedPlayers = new Map();
            this.intervals = [];

            // Network broadcast throttle: emit gameStateUpdate every Nth tick
            // Simulation stays at 60fps; network updates at ~20fps (60/3)
            this._tickCount = 0;
            this.NETWORK_TICK_DIVISOR = 3;

            // Ammo regeneration timer (FUN mode)
            this._lastAmmoRegenTime = Date.now();
        }

        start() {
            var self = this;
            this.shouldRun = true;
            console.log('GameEngine started (room: ' + (this.roomId || 'local') + ')');
            this.intervals = [];

            // Main Game Loop (60fps)
            this.intervals.push(setInterval(function () {
                if (!self.shouldRun) return;
                self.update();
            }, 1000 / 60));

            // Monster Spawning Loop
            this._scheduleNextSpawn();

            // Healing Point Spawning Loop
            this.intervals.push(setInterval(function () {
                if (!self.shouldRun) return;
                if (self.gameState.healingPoints.length < self._getHealingPointCapForLevel(self.gameState.gameLevel || 1)) {
                    self._spawnHealingPoint();
                }
            }, this.constants.HEALING_SPAWN_INTERVAL));

            // Collectible Respawn Loop
            this.intervals.push(setInterval(function () {
                if (!self.shouldRun) return;
                self.collectibleManager.respawnCollectibles();
            }, Constants.COLLECTIBLE_SPAWN_INTERVAL));
        }

        stop() {
            this.shouldRun = false;
            for (var i = 0; i < this.intervals.length; i++) {
                clearInterval(this.intervals[i]);
            }
            if (this._spawnTimeout) clearTimeout(this._spawnTimeout);
            this.intervals = [];
            console.log('GameEngine stopped (room: ' + (this.roomId || 'local') + ')');
        }

        registerPlayerSend(playerId, sendFn) {
            this._sendToPlayer[playerId] = sendFn;
        }

        unregisterPlayerSend(playerId) {
            delete this._sendToPlayer[playerId];
        }

        // Delegated to GamePlayerHandler
        addPlayer(playerId, username) {
            return GamePlayerHandler.addPlayer(this, playerId, username);
        }

        removePlayer(playerId) {
            GamePlayerHandler.removePlayer(this, playerId);
        }

        disconnectPlayer(playerId) {
            GamePlayerHandler.disconnectPlayer(this, playerId);
        }

        reconnectPlayer(playerId, username, sendFn) {
            return GamePlayerHandler.reconnectPlayer(this, playerId, username, sendFn);
        }

        // Delegated to GameInputHandler
        handlePlayerInput(playerId, event, data) {
            GameInputHandler(this, playerId, event, data);
        }

        // Delegated to GameLifecycle
        _handleLevelCompleted() {
            GameLifecycle.handleLevelCompleted(this);
        }

        _handleLevelAdvance() {
            GameLifecycle.handleLevelAdvance(this);
        }

        _checkGracePeriods() {
            GameLifecycle.checkGracePeriods(this);
        }

        _checkGameEnd() {
            GameLifecycle.checkGameEnd(this);
        }

        _endGame(result) {
            GameLifecycle.endGame(this, result);
        }

        _resetLevelData(level) {
            GameLifecycle.resetLevelData(this, level);
        }

        _getHealingPointCapForLevel(level) {
            var levelEntry = this.levelData[level] || {};
            if (typeof levelEntry.maxHealingPoints === 'number') {
                return levelEntry.maxHealingPoints;
            }
            return this.constants.MAX_HEALING_POINTS;
        }

        update() {
            this.monsterManager.updateMonsters();
            this.bulletManager.update(this.gameState);
            
            // FUN mode: Ammo regeneration
            if (this.gameConfig && this.gameConfig.ammoRegenRate > 0) {
                this._lastAmmoRegenTime = this._lastAmmoRegenTime || 0;
                if (Date.now() - this._lastAmmoRegenTime >= this.gameConfig.ammoRegenRate) {
                    this._lastAmmoRegenTime = Date.now();
                    for (var playerId in this.gameState.players) {
                        var player = this.gameState.players[playerId];
                        if (player && player.ammo !== undefined && player.ammo < 100) {
                            player.ammo++;
                        }
                    }
                }
            }

            this._checkGracePeriods();
            this._checkGameEnd();

            // Check Level Completion
            var killCountVictoryDisabled = this.gameState.disableKillCountVictory === true;
            var bossKillRequired = this.gameState.requireBossKillForVictory === true;
            var bossStillAlive = bossKillRequired && this.gameState.monsters.some(function (monster) {
                return monster && monster.isBoss && monster.health > 0;
            });
            if (!killCountVictoryDisabled && this.gameState.monstersKilled >= (this.gameState.monstersToKill || 999) && !bossStillAlive && !this._levelAdvancing && !this._gameEnded) {
                if (typeof dbg === 'function') dbg('ENG-LVL', 'Level complete! killed=' + this.gameState.monstersKilled + '/' + this.gameState.monstersToKill + ' level=' + this.gameState.gameLevel + '/' + Object.keys(this.levelData).length);
                if (this.gameState.gameLevel >= Object.keys(this.levelData).length) {
                    this._endGame('victory');
                } else {
                    this._handleLevelAdvance();
                }
            }

            // Throttle network broadcasts: emit every Nth tick (~20fps)
            // Simulation keeps running at 60fps for accurate physics
            this._tickCount++;
            if (this._tickCount % this.NETWORK_TICK_DIVISOR === 0) {
                this.emitter.emit('gameStateUpdate', this.gameState);
            }
        }

        _scheduleNextSpawn() {
            var self = this;
            if (!this.shouldRun) return;

            var currentLevel = this.gameState.gameLevel || 1;
            var spawnRate = this.levelData[currentLevel] ? this.levelData[currentLevel].spawnRate : 5000;

            this._spawnTimeout = setTimeout(function () {
                if (self.shouldRun) {
                    self.monsterManager.spawnMonster();
                    self._scheduleNextSpawn();
                }
            }, spawnRate);
        }

        _generateMaze(mapStyle) {
            if (this.gameConfig && this.gameConfig.mapData) {
                var mapData = this.gameConfig.mapData;
                this.walls = mapData.walls || [];
                this.wallGrid = new WallGrid(
                    mapData.grid,
                    mapData.rows,
                    mapData.cols,
                    mapData.cellSize || this.constants.CELL_SIZE
                );
                this.mazeGridData = {
                    rows: mapData.rows,
                    cols: mapData.cols,
                    cellSize: mapData.cellSize || this.constants.CELL_SIZE
                };
                this.spawnX = (this.gameConfig.playerSpawn && this.gameConfig.playerSpawn.x) || mapData.spawnX || 100;
                this.spawnY = (this.gameConfig.playerSpawn && this.gameConfig.playerSpawn.y) || mapData.spawnY || 100;
                this.paths = mapData.paths || null;
                return;
            }

            var mazeResult = MapGeneratorFactory.generateMap(mapStyle, this.constants.WORLD_WIDTH, this.constants.WORLD_HEIGHT, this.constants.CELL_SIZE);
            this.walls = mazeResult.walls;
            this.wallGrid = new WallGrid(mazeResult.grid, mazeResult.rows, mazeResult.cols, this.constants.CELL_SIZE);
            this.mazeGridData = {
                rows: mazeResult.rows,
                cols: mazeResult.cols,
                cellSize: this.constants.CELL_SIZE
            };
            this.spawnX = mazeResult.spawnX;
            this.spawnY = mazeResult.spawnY;
            // Optional decorative ground paths (hand-composed maps only).
            // Purely visual: collision still comes from the wall grid.
            this.paths = mazeResult.paths || null;
        }

        _getWallData() {
            return {
                walls: this.walls,
                paths: this.paths || null,
                gridFlat: this._flattenGrid(),
                rows: this.mazeGridData.rows,
                cols: this.mazeGridData.cols,
                cellSize: this.mazeGridData.cellSize,
                spawnX: this.spawnX,
                spawnY: this.spawnY
            };
        }

        _flattenGrid() {
            var grid = this.wallGrid.grid;
            var flat = [];
            for (var r = 0; r < this.mazeGridData.rows; r++) {
                for (var c = 0; c < this.mazeGridData.cols; c++) {
                    flat.push(grid[r][c] ? 1 : 0);
                }
            }
            return flat;
        }

        _spawnHealingPoint() {
            if (this.gameState.healingPoints.length >= this._getHealingPointCapForLevel(this.gameState.gameLevel || 1)) {
                return;
            }

            var pointSize = 30;
            var minPlayerDistance = 120;
            var maxPlayerDistance = 520;
            var minHealingSpacing = 90;
            var attempts = 0;
            var position = null;

            while (attempts < 80 && !position) {
                position = this._findHealingPointSpawnPosition(
                    pointSize,
                    minPlayerDistance,
                    maxPlayerDistance,
                    minHealingSpacing
                );
                attempts++;
            }

            if (position) {
                this.gameState.healingPoints.push({
                    id: Date.now() + Math.random(),
                    x: position.x,
                    y: position.y,
                    width: pointSize,
                    height: pointSize
                });
            }
        }

        _findHealingPointSpawnPosition(pointSize, minPlayerDistance, maxPlayerDistance, minHealingSpacing) {
            var playerAnchors = Object.keys(this.gameState.players)
                .map(function (code) { return this.gameState.players[code]; }, this)
                .filter(function (player) {
                    return player && player.state === 'alive' && typeof player.x === 'number' && typeof player.y === 'number';
                });

            var fallbackAnchor = { x: this.spawnX || this.constants.WORLD_WIDTH / 2, y: this.spawnY || this.constants.WORLD_HEIGHT / 2 };
            var anchor = playerAnchors.length > 0
                ? playerAnchors[Math.floor(Math.random() * playerAnchors.length)]
                : fallbackAnchor;

            var angle = Math.random() * Math.PI * 2;
            var distanceFromAnchor = minPlayerDistance + Math.random() * (maxPlayerDistance - minPlayerDistance);
            var x = anchor.x + Math.cos(angle) * distanceFromAnchor;
            var y = anchor.y + Math.sin(angle) * distanceFromAnchor;

            var margin = pointSize + 40;
            x = Math.max(margin, Math.min(this.constants.WORLD_WIDTH - margin, x));
            y = Math.max(margin, Math.min(this.constants.WORLD_HEIGHT - margin, y));

            if (this.wallGrid && this.wallGrid.collides(x, y, pointSize, pointSize)) {
                return null;
            }

            var tooCloseToOtherHealing = this.gameState.healingPoints.some(function (hp) {
                var dx = hp.x - x;
                var dy = hp.y - y;
                return Math.sqrt(dx * dx + dy * dy) < minHealingSpacing;
            });
            if (tooCloseToOtherHealing) {
                return null;
            }

            return { x: x, y: y };
        }
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = GameEngine;
    } else if (typeof window !== 'undefined') {
        window.GameEngine = GameEngine;
    }
})();
