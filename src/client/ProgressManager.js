/**
 * ProgressManager - Local progress persistence for missions.
 * 
 * Stores completed missions, unlocked chapters, and XP in localStorage.
 * Designed to be easily extended for server-side sync in the future.
 */
(function () {
    
    const STORAGE_KEY = 'missionProgress';
    const SCHEMA_VERSION = 1;

    const ACHIEVEMENTS = [
        { id: 'first-verse', threshold: 1, title: 'First Verse', description: 'Master your first verse' },
        { id: 'five-verses', threshold: 5, title: 'Five Verses', description: 'Master five verses' },
        { id: 'ten-verses', threshold: 10, title: 'Ten Verses', description: 'Master ten verses' }
    ];
    
    // Default progress state
    const DEFAULT_PROGRESS = {
        schemaVersion: SCHEMA_VERSION,
        completedMissions: [],
        currentWorldId: 'chapter1',
        unlockedWorlds: ['chapter1'],
        missionStars: {},
        totalXP: 0,
        versesLearned: [],  // Array of verse references seen as learned
        masteredVerses: {}, // reference -> { reference, masteredAt, lastMasteredAt, count, mistakes, category, language, source }
        achievements: [],   // [{ id, unlockedAt }]
        lastPlayedAt: null
    };
    
    class ProgressManager {
        constructor() {
            this._progress = null;
            this._syncManager = null;
            this._load();
            this._migrateVerseFocusProgress();
        }

        /**
         * Fold old Verse Focus local records into the account mastery map.
         * Those entries were only written after the three-stage ladder, so they
         * are valid mastery evidence and should not be lost on upgrade.
         */
        _migrateVerseFocusProgress() {
            try {
                if (typeof localStorage === 'undefined') return;
                const raw = localStorage.getItem('verseFocusProgress.v1');
                if (!raw) return;
                const legacy = JSON.parse(raw);
                if (!legacy || !legacy.learned || typeof legacy.learned !== 'object') return;
                const mastered = this._progress.masteredVerses || {};
                const learned = this._progress.versesLearned || [];
                let changed = false;
                Object.keys(legacy.learned).forEach((reference) => {
                    const record = legacy.learned[reference] || {};
                    if (!mastered[reference]) {
                        mastered[reference] = {
                            reference: reference,
                            masteredAt: record.lastAt ? new Date(record.lastAt).toISOString() : new Date().toISOString(),
                            lastMasteredAt: record.lastAt ? new Date(record.lastAt).toISOString() : new Date().toISOString(),
                            count: record.count || 1,
                            mistakes: record.mistakes || 0,
                            category: '',
                            language: (typeof I18n !== 'undefined' && I18n.getLang) ? I18n.getLang() : 'en',
                            source: 'verse-focus'
                        };
                        changed = true;
                    }
                    if (!learned.includes(reference)) {
                        learned.push(reference);
                        changed = true;
                    }
                });
                if (changed) {
                    this._progress.masteredVerses = mastered;
                    this._progress.versesLearned = learned;
                    this._evaluateAchievements();
                    this._save();
                }
            } catch (error) {
                console.warn('ProgressManager: could not migrate Verse Focus progress', error);
            }
        }
        
        /**
         * Wire up a SyncManager for automatic change queuing.
         * @param {SyncManager} syncManager
         */
        setSyncManager(syncManager) {
            this._syncManager = syncManager;
        }
        
        /**
         * Load progress from localStorage.
         */
        _load() {
            try {
                const stored = localStorage.getItem(STORAGE_KEY);
                if (stored) {
                    const data = JSON.parse(stored);
                    
                    // Validate schema version
                    if (data.schemaVersion !== SCHEMA_VERSION) {
                        console.warn('ProgressManager: Schema version mismatch, resetting');
                        this._progress = { ...DEFAULT_PROGRESS };
                        return;
                    }
                    
                    // Merge with defaults to ensure all fields exist (handles new fields added later)
                    this._progress = {
                        ...DEFAULT_PROGRESS,
                        ...data,
                        versesLearned: data.versesLearned || [],  // Ensure versesLearned exists
                        masteredVerses: data.masteredVerses || {},
                        achievements: Array.isArray(data.achievements) ? data.achievements : []
                    };
                } else {
                    this._progress = { ...DEFAULT_PROGRESS };
                }
            } catch (error) {
                console.error('ProgressManager: Failed to load progress', error);
                this._progress = { ...DEFAULT_PROGRESS };
            }
        }
        
        /**
         * Save progress to localStorage.
         */
        _save() {
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(this._progress));
            } catch (error) {
                console.error('ProgressManager: Failed to save progress', error);
            }
        }
        
        /**
         * Get current progress state.
         * @returns {Object} Progress object
         */
        getProgress() {
            return {
                ...this._progress,
                masteredVerses: { ...(this._progress.masteredVerses || {}) },
                achievements: [...(this._progress.achievements || [])]
            };
        }
        
        /**
         * Check if a mission has been completed.
         * @param {string} missionId - Mission ID
         * @returns {boolean}
         */
        isMissionCompleted(missionId) {
            return this._progress.completedMissions.includes(missionId);
        }
        
        /**
         * Get count of completed missions in a world.
         * @param {string} worldId - World ID
         * @param {Array} missionIds - Array of mission IDs in the world
         * @returns {number} Number of completed missions
         */
        getCompletedCount(worldId, missionIds) {
            return missionIds.filter(id => this.isMissionCompleted(id)).length;
        }
        
        /**
         * Mark a mission as completed.
         * @param {string} missionId - Mission ID
         * @param {number} stars - Number of stars earned (1-3)
         * @param {number} xpEarned - XP earned from mission
         */
        completeMission(missionId, stars = 1, xpEarned = 0) {
            if (!this._progress.completedMissions.includes(missionId)) {
                this._progress.completedMissions.push(missionId);
            }
            
            // Update stars (keep best)
            const currentStars = this._progress.missionStars[missionId] || 0;
            if (stars > currentStars) {
                this._progress.missionStars[missionId] = stars;
            }
            
            // Add XP
            this._progress.totalXP += xpEarned;
            
            // Update timestamp
            this._progress.lastPlayedAt = new Date().toISOString();
            
            this._save();
            
            // Queue change for server sync
            if (this._syncManager) {
                this._syncManager.queueChange({
                    type: 'missionComplete',
                    missionId, stars, xpEarned,
                    timestamp: Date.now()
                });
            }
            
            console.log('ProgressManager: Mission completed', missionId, 'stars:', stars, 'XP:', xpEarned);
        }
        
        /**
         * Check if a world is unlocked.
         * @param {string} worldId - World ID
         * @returns {boolean}
         */
        isWorldUnlocked(worldId) {
            return this._progress.unlockedWorlds.includes(worldId);
        }
        
        /**
         * Unlock a world.
         * @param {string} worldId - World ID
         */
        unlockWorld(worldId) {
            if (!this._progress.unlockedWorlds.includes(worldId)) {
                this._progress.unlockedWorlds.push(worldId);
                this._save();
                
                // Queue change for server sync
                if (this._syncManager) {
                    this._syncManager.queueChange({
                        type: 'worldUnlock',
                        worldId,
                        timestamp: Date.now()
                    });
                }
                
                console.log('ProgressManager: World unlocked', worldId);
            }
        }
        
        /**
         * Check and update world unlocks based on progress.
         * @param {Array} worlds - Array of world objects with unlockRequirements
         */
        async checkUnlocks(worlds) {
            for (const world of worlds) {
                if (this.isWorldUnlocked(world.id)) continue;
                
                if (!world.unlockRequirement) {
                    // No requirement = always unlocked
                    this.unlockWorld(world.id);
                    continue;
                }
                
                const req = world.unlockRequirement;
                if (req.chapterId && req.missionsCompleted) {
                    // Get mission IDs for required world
                    const reqWorld = worlds.find(w => w.id === req.chapterId);
                    if (reqWorld && reqWorld.missionIds) {
                        const completed = this.getCompletedCount(req.chapterId, reqWorld.missionIds);
                        if (completed >= req.missionsCompleted) {
                            this.unlockWorld(world.id);
                        }
                    }
                }
            }
        }
        
        /**
         * Get current world ID.
         * @returns {string}
         */
        getCurrentWorldId() {
            return this._progress.currentWorldId;
        }
        
        /**
         * Set current world ID.
         * @param {string} worldId - World ID
         */
        setCurrentWorld(worldId) {
            this._progress.currentWorldId = worldId;
            this._save();
        }
        
        /**
         * Get stars for a mission.
         * @param {string} missionId - Mission ID
         * @returns {number} Stars (0-3)
         */
        getMissionStars(missionId) {
            return this._progress.missionStars[missionId] || 0;
        }
        
        /**
         * Get total XP.
         * @returns {number}
         */
        getTotalXP() {
            return this._progress.totalXP;
        }
        
        /**
         * Add a learned verse reference.
         * @param {string} verseRef - Verse reference (e.g., "John 3:16")
         * @returns {boolean} True if newly added, false if already learned
         */
        addVerseLearned(verseRef) {
            if (!verseRef) return false;
            
            // Ensure versesLearned array exists
            if (!this._progress.versesLearned) {
                this._progress.versesLearned = [];
            }
            
            // Normalize the reference
            const normalized = verseRef.trim();
            
            // Check if already learned
            if (this._progress.versesLearned.includes(normalized)) {
                return false;
            }
            
            // Add to array
            this._progress.versesLearned.push(normalized);
            this._save();
            
            // Notify listeners (HUD counters, review views) immediately.
            if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
                window.dispatchEvent(new CustomEvent('progressUpdated', { detail: this._progress }));
            }

            // Queue sync if available
            if (this._syncManager) {
                this._syncManager.queueChange({ 
                    type: 'verseLearned', 
                    verseRef: normalized 
                });
                this._syncManager.sync();
            }
            
            return true;
        }
        
        /**
         * Get all learned verse references.
         * @returns {string[]} Array of verse references
         */
        getVersesLearned() {
            return [...(this._progress.versesLearned || [])];
        }
        
        /**
         * Check if a verse has been learned.
         * @param {string} verseRef - Verse reference
         * @returns {boolean}
         */
        isVerseLearned(verseRef) {
            const normalized = verseRef?.trim();
            const learned = this._progress.versesLearned || [];
            return normalized ? learned.includes(normalized) : false;
        }
        
        /**
         * Get count of learned verses.
         * @returns {number}
         */
        getVersesLearnedCount() {
            return (this._progress.versesLearned || []).length;
        }

        /**
         * Record a confirmed mastery event (all three Verse Focus stages).
         * Adds to the legacy learned list for counts and leaderboards, and to
         * the richer mastery map used by review and achievements.
         */
        recordVerseMastered(verseRef, details) {
            if (!verseRef) {
                return { newlyMastered: false, newlyLearned: false, achievements: [] };
            }
            const reference = verseRef.trim();
            details = details || {};
            const mastered = this._progress.masteredVerses || {};
            const existing = mastered[reference];
            const now = new Date().toISOString();
            const isNewMastery = !existing;

            mastered[reference] = {
                reference: reference,
                masteredAt: existing ? existing.masteredAt : now,
                lastMasteredAt: now,
                count: (existing ? existing.count || 1 : 0) + 1,
                mistakes: (existing ? existing.mistakes || 0 : 0) + (details.mistakes || 0),
                category: details.category || (existing && existing.category) || '',
                language: details.language || (existing && existing.language) ||
                    ((typeof I18n !== 'undefined' && I18n.getLang) ? I18n.getLang() : 'en'),
                source: details.source || (existing && existing.source) || 'verse-focus'
            };
            this._progress.masteredVerses = mastered;
            this._save();

            const newAchievements = this._evaluateAchievements();
            const newlyLearned = this.addVerseLearned(reference);

            if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
                window.dispatchEvent(new CustomEvent('progressUpdated', { detail: this._progress }));
            }
            if (this._syncManager) {
                this._syncManager.queueChange({
                    type: 'verseMastered',
                    verseRef: reference,
                    masteredAt: mastered[reference].masteredAt
                });
                this._syncManager.sync();
            }

            return {
                newlyMastered: isNewMastery,
                newlyLearned: newlyLearned,
                achievements: newAchievements
            };
        }

        getMasteredVerses() {
            const mastered = this._progress.masteredVerses || {};
            return Object.keys(mastered)
                .map((key) => mastered[key])
                .filter(Boolean)
                .sort((a, b) => String(b.lastMasteredAt || b.masteredAt).localeCompare(String(a.lastMasteredAt || a.masteredAt)));
        }

        getMasteredVerseCount() {
            return Object.keys(this._progress.masteredVerses || {}).length;
        }

        isVerseMastered(verseRef) {
            if (!verseRef) return false;
            return !!(this._progress.masteredVerses || {})[verseRef.trim()];
        }

        getAchievements() {
            const unlocked = this._progress.achievements || [];
            return ACHIEVEMENTS.map((definition) => {
                const record = unlocked.find((item) => (item.id || item) === definition.id);
                return {
                    ...definition,
                    unlocked: !!record,
                    unlockedAt: record ? record.unlockedAt : null
                };
            });
        }

        _evaluateAchievements() {
            const count = this.getMasteredVerseCount();
            const unlocked = Array.isArray(this._progress.achievements) ? this._progress.achievements : [];
            const newlyUnlocked = [];
            ACHIEVEMENTS.forEach((definition) => {
                if (count >= definition.threshold && !unlocked.some((item) => (item.id || item) === definition.id)) {
                    const record = { id: definition.id, unlockedAt: new Date().toISOString() };
                    unlocked.push(record);
                    newlyUnlocked.push(definition);
                }
            });
            if (newlyUnlocked.length) {
                this._progress.achievements = unlocked;
                this._save();
            }
            return newlyUnlocked;
        }
        
        /**
         * Overwrite local progress with server-synced data.
         * Used by SyncManager after a successful sync.
         * 
         * Note: The server sends Mongoose docs where `missionStars` is a Map object.
         * We convert it to a plain object for localStorage compatibility.
         * @param {Object} syncedProgress - Progress data from server
         */
        overwriteProgress(syncedProgress) {
            // Convert Mongoose Maps to plain objects (missionStars comes as { _data: ... } or entries)
            let stars = syncedProgress.missionStars || this._progress.missionStars;
            if (stars && typeof stars === 'object' && !(stars instanceof Object && !Array.isArray(stars))) {
                // Already a plain object, fine
            }
            // If it's a Mongoose Map or has entries(), convert it
            if (stars && typeof stars.entries === 'function') {
                const plain = {};
                for (const [k, v] of stars.entries()) {
                    plain[k] = v;
                }
                stars = plain;
            }
            // If it has $__, it's a Mongoose subdoc — use toJSON
            if (stars && stars.toJSON) {
                stars = stars.toJSON();
            }

            this._progress = {
                ...this._progress,
                completedMissions: syncedProgress.completedMissions || this._progress.completedMissions,
                unlockedWorlds: syncedProgress.unlockedWorlds || this._progress.unlockedWorlds,
                missionStars: stars,
                totalXP: Math.max(this._progress.totalXP, syncedProgress.totalXP || 0),
                versesLearned: syncedProgress.versesLearned || this._progress.versesLearned,
                masteredVerses: (syncedProgress.masteredVerses && typeof syncedProgress.masteredVerses === 'object' && !syncedProgress.masteredVerses.entries)
                    ? syncedProgress.masteredVerses
                    : this._progress.masteredVerses,
                achievements: Array.isArray(syncedProgress.achievements)
                    ? syncedProgress.achievements
                    : this._progress.achievements,
                lastPlayedAt: syncedProgress.updatedAt || this._progress.lastPlayedAt
            };
            this._save();
            
            // Trigger any UI updates needed
            window.dispatchEvent(new CustomEvent('progressUpdated', { detail: this._progress }));
        }

        /**
         * Reset all progress.
         */
        reset() {
            this._progress = { ...DEFAULT_PROGRESS, masteredVerses: {}, achievements: [] };
            this._save();
            console.log('ProgressManager: Progress reset');
        }
    }
    
    // Create singleton instance
    var progressManagerInstance = new ProgressManager();
    
    // Export for browser (localStorage is browser-only)
    if (typeof window !== 'undefined') {
        window.ProgressManager = ProgressManager;
        window.progressManager = progressManagerInstance;
    }
})();
