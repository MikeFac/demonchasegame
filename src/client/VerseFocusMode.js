/**
 * VerseFocusMode - "one demon, one verse at a time" learning mode.
 *
 * A session is one demon and three short verses. Each verse goes through a
 * calm read-first study card, then three questions that get harder:
 *   1. one missing word (choose from four)
 *   2. cloze with three blanks
 *   3. cloze with roughly half the verse blanked
 *
 * A wrong answer keeps the same verse and replays the same question after a
 * second look. The verse only advances when all three stages are answered.
 *
 * IIFE pattern; exposes window.VerseFocusMode.
 */
(function () {
    const STORAGE_KEY = 'verseFocusProgress.v1';
    const SESSION_VERSE_COUNT = 3;
    const DEMON_POOL = [
        'Fear', 'Doubt', 'Shame', 'Condemnation', 'Confusion',
        'Temptation', 'Pride', 'Unbelief', 'Despair', 'Ignorance', 'Infirmity'
    ];

    let active = false;
    let pending = null;
    let session = null;
    let overlayEl = null;

    // ---------------------------------------------------------------- storage

    function loadProgress() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) : null;
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (error) {
            return {};
        }
    }

    function saveProgress(progress) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
        } catch (error) {
            // Private browsing or a full quota: progress just won't persist.
        }
    }

    function getLearnedCount() {
        const progress = loadProgress();
        return progress.learned && typeof progress.learned === 'object'
            ? Object.keys(progress.learned).length
            : 0;
    }

    function markVersePracticed(reference, mistakes) {
        if (!reference) return;
        const progress = loadProgress();
        progress.learned = progress.learned || {};
        const previous = progress.learned[reference] || { count: 0 };
        progress.learned[reference] = {
            count: previous.count + 1,
            lastAt: Date.now(),
            mistakes: (previous.mistakes || 0) + (mistakes || 0)
        };
        progress.recent = Array.isArray(progress.recent) ? progress.recent : [];
        progress.recent = progress.recent.filter(function (ref) { return ref !== reference; });
        progress.recent.unshift(reference);
        progress.recent = progress.recent.slice(0, 40);
        saveProgress(progress);
    }

    // ------------------------------------------------------------- selection

    function wordCount(verse) {
        return String((verse && verse.Text) || '').trim().split(/\s+/).filter(Boolean).length;
    }

    function shuffled(list) {
        const copy = list.slice();
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const tmp = copy[i];
            copy[i] = copy[j];
            copy[j] = tmp;
        }
        return copy;
    }

    function pickDemon() {
        const progress = loadProgress();
        const last = progress.lastDemon;
        const candidates = DEMON_POOL.filter(function (demon) { return demon !== last; });
        return shuffled(candidates.length ? candidates : DEMON_POOL)[0];
    }

    function pickSessionVerses(category) {
        const progress = loadProgress();
        const recent = Array.isArray(progress.recent) ? progress.recent : [];
        const learned = progress.learned || {};
        const pool = (typeof organizedVerses !== 'undefined' && organizedVerses && organizedVerses[category]) || [];

        function isFresh(verse) {
            const ref = verse.Reference || verse.EnglishRef || '';
            return recent.indexOf(ref) === -1 && !learned[ref];
        }

        let candidates = pool.filter(function (verse) {
            return wordCount(verse) <= 18 && isFresh(verse);
        });
        if (candidates.length < SESSION_VERSE_COUNT) {
            candidates = pool.filter(function (verse) {
                return wordCount(verse) <= 24 && isFresh(verse);
            });
        }
        if (candidates.length < SESSION_VERSE_COUNT) {
            candidates = pool.slice();
        }

        // Shortest first, then take a random three from the shortest ten so
        // every session feels different without handing out long verses.
        candidates.sort(function (a, b) { return wordCount(a) - wordCount(b); });
        const shortlist = shuffled(candidates.slice(0, Math.min(10, candidates.length)));
        return shortlist.slice(0, SESSION_VERSE_COUNT);
    }

    // --------------------------------------------------------------- overlays

    function ensureOverlay() {
        if (overlayEl && document.body.contains(overlayEl)) return overlayEl;

        const stack = document.getElementById('gameCanvasStack');
        if (!stack) return null;

        overlayEl = document.createElement('div');
        overlayEl.id = 'verseFocusOverlay';
        overlayEl.className = 'vf-overlay';
        overlayEl.addEventListener('click', function (event) {
            const actionEl = event.target.closest ? event.target.closest('[data-vf-action]') : null;
            if (!actionEl) return;
            event.preventDefault();
            handleOverlayAction(actionEl.getAttribute('data-vf-action'));
        });
        stack.appendChild(overlayEl);
        return overlayEl;
    }

    function removeOverlay() {
        if (overlayEl && overlayEl.parentNode) {
            overlayEl.parentNode.removeChild(overlayEl);
        }
        overlayEl = null;
    }

    function stageDots(stage) {
        let html = '<div class="vf-dots">';
        for (let i = 1; i <= 3; i++) {
            const state = i < stage ? 'done' : (i === stage ? 'current' : '');
            html += '<span class="vf-dot ' + state + '"></span>';
        }
        html += '</div>';
        return html;
    }

    function demonArt(demon) {
        if (typeof DEMON_TYPES !== 'undefined' && DEMON_TYPES[demon]) {
            return DEMON_TYPES[demon];
        }
        return 'images/monsters/fear_demon.png';
    }

    function demonLabel(demon) {
        return typeof tDemon === 'function' ? tDemon(demon) : demon;
    }

    function categoryLabel(category) {
        return typeof tCategory === 'function' ? tCategory(category) : category;
    }

    function showStudyCard(options) {
        options = options || {};
        const el = ensureOverlay();
        if (!el) return;

        pauseEngine();

        const verse = session && session.verses[session.index];
        if (!verse) return;

        const retry = options.retry === true;
        const progressText = 'VERSE ' + (session.index + 1) + ' OF ' + session.verses.length;

        el.innerHTML =
            '<div class="vf-card">' +
                '<div class="vf-top">' +
                    '<span class="vf-progress">' + progressText + '</span>' +
                    '<span class="vf-demon-name">' + escapeHtml(demonLabel(session.demon)) + '</span>' +
                '</div>' +
                '<div class="vf-demon-art"><img src="' + escapeHtml(demonArt(session.demon)) + '" alt=""></div>' +
                '<p class="vf-instruction">' + (retry ? 'Look at it once more. Then try the same question.' : 'Read it once, slowly. There is no timer.') + '</p>' +
                '<blockquote class="vf-verse">' + escapeHtml(verse.Text || '') + '</blockquote>' +
                '<p class="vf-ref">' + escapeHtml(verse.Reference || verse.EnglishRef || '') +
                    ' <span>&middot; ' + escapeHtml(categoryLabel(session.category)) + '</span></p>' +
                (retry ? '' : stageDots(0)) +
                '<button class="vf-primary" data-vf-action="' + (retry ? 'retry' : 'begin') + '">' +
                    (retry ? 'Try again' : "I'm ready") +
                '</button>' +
                '<p class="vf-hint">' + (retry ? 'Wrong answers are cheap here. Same verse, another try.' : 'Three questions follow. They get a little harder each time.') + '</p>' +
            '</div>';
        el.classList.add('open');
    }

    function showVerseComplete() {
        const el = ensureOverlay();
        if (!el) return;

        pauseEngine();

        const verse = session && session.verses[session.index];
        if (!verse) return;
        const isLast = session.index >= session.verses.length - 1;
        const masteredCount = (window.progressManager &&
            typeof window.progressManager.getMasteredVerseCount === 'function')
            ? window.progressManager.getMasteredVerseCount()
            : 0;

        el.innerHTML =
            '<div class="vf-card vf-card--win">' +
                '<div class="vf-check">&#10003;</div>' +
                '<p class="vf-kicker">VERSE ' + (session.index + 1) + ' OF ' + session.verses.length + ' PRACTICED</p>' +
                '<h2 class="vf-title">' + escapeHtml(demonLabel(session.demon)) + ' lost its grip.</h2>' +
                '<blockquote class="vf-verse">' + escapeHtml(verse.Text || '') + '</blockquote>' +
                '<p class="vf-ref">' + escapeHtml(verse.Reference || verse.EnglishRef || '') + '</p>' +
                '<p class="vf-hint">' + (session.mistakes > 0
                    ? 'You needed ' + session.mistakes + ' retr' + (session.mistakes === 1 ? 'y' : 'ies') + '. That is how it sticks.'
                    : 'Three clean answers. Well done.') +
                    (session.newlyLearned ? ' Saved to your learned verses.' : '') + '</p>' +
                (session.newAchievements && session.newAchievements.length
                    ? '<div class="vf-achievements">' + session.newAchievements.map(function (achievement) {
                        return '<span class="vf-achievement">Achievement unlocked: ' + escapeHtml(achievement.title) + '</span>';
                    }).join('') + '</div>'
                    : '') +
                '<p class="vf-mastery-count">' + masteredCount +
                    ' verse' + (masteredCount === 1 ? '' : 's') + ' mastered</p>' +
                '<button class="vf-primary" data-vf-action="' + (isLast ? 'finish' : 'nextVerse') + '">' +
                    (isLast ? 'Finish session' : 'Next verse') +
                '</button>' +
            '</div>';
        el.classList.add('open');
    }

    function showSessionComplete() {
        const el = ensureOverlay();
        if (!el) return;

        pauseEngine();

        const rows = (session ? session.verses : []).map(function (verse) {
            return '<li><span>' + escapeHtml(verse.Reference || verse.EnglishRef || '') + '</span>' +
                '<em>practiced</em></li>';
        }).join('');

        el.innerHTML =
            '<div class="vf-card vf-card--win">' +
                '<div class="vf-check">&#10003;</div>' +
                '<p class="vf-kicker">SESSION COMPLETE</p>' +
                '<h2 class="vf-title">Three verses, one demon.</h2>' +
                '<ul class="vf-list">' + rows + '</ul>' +
                '<p class="vf-hint">Short and repeated beats fast and forgotten.</p>' +
                '<button class="vf-primary" data-vf-action="anotherDemon">Another demon</button>' +
                '<button class="vf-secondary" data-vf-action="menu">Back to menu</button>' +
            '</div>';
        el.classList.add('open');
    }

    function hideOverlay() {
        if (overlayEl) {
            overlayEl.classList.remove('open');
            overlayEl.innerHTML = '';
        }
        resumeEngine();
    }

    function escapeHtml(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    // ---------------------------------------------------------------- engine

    function pauseEngine() {
        if (typeof gameState !== 'undefined' && gameState) gameState.pausedForStory = true;
        if (typeof network !== 'undefined' && network && network.engine) {
            try {
                if (network.engine.shouldRun) network.engine.stop();
            } catch (error) {
                console.warn('VerseFocus: could not pause engine', error);
            }
        }
    }

    function resumeEngine() {
        if (typeof gameState !== 'undefined' && gameState) gameState.pausedForStory = false;
        if (typeof network !== 'undefined' && network && network.engine) {
            try {
                if (!network.engine.shouldRun) network.engine.start();
            } catch (error) {
                console.warn('VerseFocus: could not resume engine', error);
            }
        }
    }

    // ------------------------------------------------------------- quiz flow

    function showStage(stage) {
        if (!session) return;
        const verse = session.verses[session.index];
        if (!verse) return;

        session.stage = stage;
        session.awaitingAnswer = true;
        hideOverlay();

        const shown = window.QuizManager && typeof QuizManager.showVerseFocusQuiz === 'function'
            ? QuizManager.showVerseFocusQuiz(verse, stage)
            : false;

        if (!shown) {
            console.warn('VerseFocus: could not build quiz for stage', stage);
            showStudyCard({ retry: true });
        }
    }

    function startDuel(index) {
        if (!session) return;
        session.index = index;
        session.stage = 0;
        session.mistakes = 0;
        session.awaitingAnswer = false;
        session.duelComplete = false;
        session.practiced = false;
        session.lastAnswerCorrect = true;
        showStudyCard();
    }

    function onAnswered(correct) {
        if (!session) return;
        session.awaitingAnswer = false;
        session.lastAnswerCorrect = !!correct;
        // The answer reveal is a teaching moment: freeze the room so the
        // player can read the whole verse without taking contact damage.
        pauseEngine();
        if (correct) {
            if (session.stage >= 3) {
                session.duelComplete = true;
            } else {
                session.stage += 1;
            }
        } else {
            session.mistakes += 1;
        }
    }

    function afterReveal() {
        if (!session) return;

        if (session.duelComplete) {
            if (session.practiced) { showVerseComplete(); return; }
            session.practiced = true;
            const verse = session.verses[session.index];
            const learnedRef = verse.Reference || verse.EnglishRef;
            markVersePracticed(learnedRef, session.mistakes);

            // Completion of all three stages is the mastery event: add the
            // verse to the account-wide learned list so it counts in the HUD,
            // syncs to the server, and can appear in review and group stats.
            session.newlyLearned = false;
            session.newAchievements = [];
            if (learnedRef && window.progressManager &&
                typeof window.progressManager.recordVerseMastered === 'function') {
                const result = window.progressManager.recordVerseMastered(learnedRef, {
                    mistakes: session.mistakes,
                    category: verse.Category || session.category,
                    source: 'verse-focus'
                });
                session.newlyLearned = result.newlyLearned === true;
                session.newAchievements = result.achievements || [];
            } else if (learnedRef && window.progressManager &&
                typeof window.progressManager.addVerseLearned === 'function') {
                session.newlyLearned = window.progressManager.addVerseLearned(learnedRef) === true;
            }

            const progress = loadProgress();
            progress.lastDemon = session.demon;
            saveProgress(progress);

            showVerseComplete();
            return;
        }

        if (!session.lastAnswerCorrect) {
            // A wrong answer always earns one more look at the full verse.
            showStudyCard({ retry: true });
            return;
        }

        showStage(session.stage);
    }

    function handleOverlayAction(action) {
        switch (action) {
            case 'begin':
                showStage(1);
                return;
            case 'retry':
                showStage(session ? session.stage : 1);
                return;
            case 'nextVerse':
                startDuel(session.index + 1);
                return;
            case 'finish':
                showSessionComplete();
                return;
            case 'anotherDemon':
                exit();
                if (typeof window.startVerseFocus === 'function') {
                    window.startVerseFocus();
                }
                return;
            case 'menu':
                exit();
                if (typeof showMainMenu === 'function') showMainMenu();
                return;
            default:
                return;
        }
    }

    // ---------------------------------------------------------------- public

    function prepare() {
        const demon = pickDemon();
        let category = 'Faith';
        try {
            category = (typeof LevelConfig !== 'undefined' && typeof LevelConfig.getBestCategoryForMonster === 'function')
                ? (LevelConfig.getBestCategoryForMonster(demon) || 'Faith')
                : 'Faith';
        } catch (error) {
            category = 'Faith';
        }

        active = true;
        session = null;
        pending = { demon: demon, category: category };

        const progress = loadProgress();
        progress.lastDemon = demon;
        saveProgress(progress);
        return pending;
    }

    function buildConfig() {
        const demon = pending ? pending.demon : 'Fear';
        const category = pending ? pending.category : 'Faith';

        return {
            balance: {
                monsterHealth: 0.7,
                monsterDamage: 0.06,
                monsterSpeed: 0.9,
                spawnRate: 1.0,
                maxMonsters: 1.0,
                healingFrequency: 1.0
            },
            levels: [{
                qualities: [category],
                monsters: [demon],
                monstersToKill: 9999,
                // Pressure is the point: a steady stream, not one lonely demon.
                maxMonsters: 6,
                spawnRate: 3.0,
                mapStyle: 'classic',
                terrainTheme: 'earth'
            }],
            // Keep every demon in the camera's orbit so pressure is visible.
            spawnRange: { min: 300, max: 650, forwardOnly: true },
            quizSettings: {
                firstLetter: 0,
                missingWord: 35,
                categoryMatch: 0,
                trueFalse: 0,
                cloze: 65,
                needComparison: 0
            },
            disableLevelBoss: true
        };
    }

    /**
     * Put the first wave on the board the moment the study card appears, so
     * closing it reveals demons already closing in instead of an empty room.
     */
    function seedSessionMonsters(count) {
        if (typeof network === 'undefined' || !network || !network.engine) return;
        const manager = network.engine.monsterManager;
        if (!manager || typeof manager.spawnMonsterAtDistance !== 'function') return;
        for (let i = 0; i < count; i++) {
            try {
                const before = manager.gameState.monsters.length;
                manager.spawnMonster();
                if (manager.gameState.monsters.length > before) {
                    const spawned = manager.gameState.monsters[manager.gameState.monsters.length - 1];
                    // Seed chasers, not idle wanderers: the first wave should
                    // come straight at the player.
                    spawned.chaser = true;
                    spawned.behaviorType = 'chaser';
                }
            } catch (error) {
                console.warn('VerseFocus: could not seed a monster', error);
            }
        }
    }

    function begin() {
        if (!active || !pending) return;

        let verses = pickSessionVerses(pending.category);
        let category = pending.category;
        if (!verses.length && typeof organizedVerses !== 'undefined' && organizedVerses) {
            // Localized or trimmed content may not carry this category. Fall
            // back to any populated category rather than dumping the player out.
            const fallback = Object.keys(organizedVerses).find(function (key) {
                return Array.isArray(organizedVerses[key]) && organizedVerses[key].length > 0;
            });
            if (fallback) {
                category = fallback;
                verses = pickSessionVerses(fallback);
            }
        }
        if (!verses.length) {
            console.error('VerseFocus: no verses available for', pending.category);
            exit();
            showMainMenu();
            return;
        }

        session = {
            demon: pending.demon,
            category: category,
            verses: verses,
            index: 0,
            stage: 0,
            mistakes: 0,
            awaitingAnswer: false,
            duelComplete: false,
            practiced: false,
            lastAnswerCorrect: true
        };

        // Keep the HUD and any fallback quiz on the session's category.
        window.vQuality = category;
        if (typeof currentQuiz !== 'undefined') currentQuiz = null;

        window.__verseFocusLastDamageAt = 0;
        seedSessionMonsters(3);
        startDuel(0);
    }

    function exit() {
        active = false;
        pending = null;
        session = null;
        removeOverlay();
    }

    function getCurrentVerse() {
        return session && session.verses ? session.verses[session.index] : null;
    }

    window.VerseFocusMode = {
        prepare: prepare,
        buildConfig: buildConfig,
        begin: begin,
        exit: exit,
        isActive: function () { return active; },
        getSession: function () { return session; },
        getCurrentVerse: getCurrentVerse,
        getLearnedCount: getLearnedCount,
        getHudText: function () {
            if (!session || !session.verses || !session.verses.length) return null;
            return 'Verse ' + (session.index + 1) + '/' + session.verses.length;
        },
        onAnswered: onAnswered,
        afterReveal: afterReveal,
        showStudyCard: showStudyCard
    };
})();
