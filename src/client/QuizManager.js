// QuizManager.js - Quiz/verse management with 4 quiz modes
// IIFE pattern, sets window.QuizManager
(function () {
    // Private state
    let answerResultTimeout = null;
    let vQuality = 'Faith';

    // game.js owns the shared category (window.vQuality) and the per-level pool
    // (QUALITIES). Read the shared value live so a category that is randomized or
    // picked after this module loaded is actually used for verse selection.
    function syncActiveQuality() {
        if (typeof window === 'undefined') return vQuality;
        if (typeof organizedVerses === 'undefined' || !organizedVerses) return vQuality;
        const shared = window.vQuality;
        if (typeof shared === 'string' && shared &&
            organizedVerses[shared] && organizedVerses[shared].length > 0) {
            vQuality = shared;
        }
        return vQuality;
    }

    function setActiveQuality(quality) {
        if (!quality) return vQuality;
        vQuality = quality;
        if (typeof window !== 'undefined') {
            window.vQuality = quality;
        }
        return vQuality;
    }

    function getLevelQualityPool(exclude) {
        const source = (typeof organizedVerses !== 'undefined' && organizedVerses) ? organizedVerses : {};
        const levelQualities = (typeof QUALITIES !== 'undefined' && Array.isArray(QUALITIES) && QUALITIES.length > 0)
            ? QUALITIES
            : Object.keys(source);
        return levelQualities.filter(function (q) {
            return q !== exclude && source[q] && source[q].length > 0;
        });
    }

    function pickRandomLevelQuality(exclude) {
        const pool = getLevelQualityPool(exclude);
        if (pool.length === 0) return null;
        return pool[Math.floor(Math.random() * pool.length)];
    }

    let missionQuizRuntime = {
        missionId: null,
        taskId: null,
        fightNumber: 0,
        currentFightNumber: 0,
        usedFocusVerse: false
    };
    let missionFinalFocusTest = null;
    // answerFullVerse is declared in game.js (global scope) so game loop can read it
    // currentQuiz is declared in game.js (global scope) so renderer/input can read it

    function organizeByCategory2(verses) {
        const categorizedVerses = {};

        verses.forEach((verse) => {
            const category = verse.Category;
            if (!categorizedVerses[category]) {
                categorizedVerses[category] = [];
            }
            categorizedVerses[category].push(verse);
        });

        return categorizedVerses;
    }

    const QUIZ_MODE_DEFINITIONS = [
        { mode: 'first_letter', settingKey: 'firstLetter' },
        { mode: 'missing_word', settingKey: 'missingWord' },
        { mode: 'category_match', settingKey: 'categoryMatch' },
        { mode: 'true_false', settingKey: 'trueFalse' },
        { mode: 'cloze', settingKey: 'cloze' },
        { mode: 'need_comparison', settingKey: 'needComparison' }
    ];

    function getMissionCombatQuizConfig() {
        const mission = typeof window !== 'undefined' ? window.currentMission : null;
        if (!mission || !mission.combatQuiz || typeof mission.combatQuiz !== 'object') return null;
        const config = Object.assign({}, mission.combatQuiz);
        const context = typeof window.getMissionQuizTaskContext === 'function'
            ? window.getMissionQuizTaskContext()
            : null;
        if (context && context.focusVerseReference) {
            config.focusVerseReference = context.focusVerseReference;
        }
        return config;
    }

    function syncMissionQuizRuntime() {
        const mission = typeof window !== 'undefined' ? window.currentMission : null;
        const missionId = mission && mission.combatQuiz ? mission.id : null;
        const context = typeof window !== 'undefined' && typeof window.getMissionQuizTaskContext === 'function'
            ? window.getMissionQuizTaskContext()
            : null;
        const taskId = context ? context.taskId : null;
        if (missionQuizRuntime.missionId !== missionId || missionQuizRuntime.taskId !== taskId) {
            missionQuizRuntime = {
                missionId: missionId,
                taskId: taskId,
                fightNumber: 0,
                currentFightNumber: 0,
                usedFocusVerse: false
            };
        }
        return getMissionCombatQuizConfig();
    }

    function beginMissionQuizFight() {
        const config = syncMissionQuizRuntime();
        if (!config) return null;
        missionQuizRuntime.fightNumber += 1;
        missionQuizRuntime.currentFightNumber = missionQuizRuntime.fightNumber;
        missionQuizRuntime.usedFocusVerse = false;
        return config;
    }

    function getAllowedQuizModes() {
        const combatQuiz = getMissionCombatQuizConfig();
        if (combatQuiz && Array.isArray(combatQuiz.allowedModes) && combatQuiz.allowedModes.length > 0) {
            return combatQuiz.allowedModes.slice();
        }
        return QUIZ_MODE_DEFINITIONS.map(function(def) { return def.mode; });
    }

    function getCurrentLanguageCapabilities() {
        if (typeof I18n !== 'undefined' && typeof I18n.getLanguageCapabilities === 'function') {
            return I18n.getLanguageCapabilities();
        }

        return {
            supportsFirstLetterQuiz: true,
            supportsAutoMissingWord: true,
            supportsAutoCloze: true,
            supportedQuizModes: {
                first_letter: true,
                missing_word: true,
                category_match: true,
                true_false: true,
                cloze: true
            }
        };
    }

    function getCategoryKey(categoryValue) {
        if (typeof I18n !== 'undefined' && typeof I18n.getCategoryKey === 'function') {
            return I18n.getCategoryKey(categoryValue);
        }
        if (typeof categoryValue === 'string') {
            return categoryValue;
        }
        return '';
    }

    function displayCategory(categoryValue) {
        const categoryKey = getCategoryKey(categoryValue);
        if (typeof window !== 'undefined' && typeof window.tCategory === 'function') {
            return window.tCategory(categoryKey);
        }
        return categoryKey || categoryValue;
    }

    function hasMissingWordQuizData(verse) {
        const qd = verse && verse.quizData && verse.quizData.missingWord;
        return !!(qd && qd.answer && qd.question && Array.isArray(qd.options) && qd.options.length > 0);
    }

    function hasCategoryMatchQuizData(verse) {
        const qd = verse && verse.quizData && verse.quizData.categoryMatch;
        return !!(qd && qd.correctCategory && Array.isArray(qd.distractors));
    }

    function hasTrueFalseQuizData(verse) {
        return !!(verse && verse.quizData && verse.quizData.trueFalse);
    }

    function hasClozeQuizData(verse) {
        const qd = verse && verse.quizData && verse.quizData.cloze;
        return !!(qd && qd.question && Array.isArray(qd.answers) && qd.answers.length > 0);
    }

    function isJapanese() {
        return typeof I18n !== 'undefined' && I18n.getLang() === 'ja';
    }

    function extractJapaneseFirstKana(reading) {
        if (typeof reading !== 'string') return '';
        const cleaned = reading.replace(/[\s\u3000]/g, '');
        for (let i = 0; i < cleaned.length; i++) {
            const ch = cleaned.charAt(i);
            if (/[ぁ-ゖゝゞー]/.test(ch)) {
                return ch;
            }
        }
        return cleaned.charAt(0) || '';
    }

    function getJapaneseFirstKanaCandidates(verse) {
        const candidates = verse && verse.quizData && verse.quizData.firstKana && Array.isArray(verse.quizData.firstKana.candidates)
            ? verse.quizData.firstKana.candidates
            : [];
        return candidates.filter(function(candidate) {
            return candidate
                && typeof candidate.surface === 'string'
                && candidate.surface.trim()
                && typeof candidate.reading === 'string'
                && extractJapaneseFirstKana(candidate.reading);
        });
    }

    function hasJapaneseFirstKanaQuizData(verse) {
        return getJapaneseFirstKanaCandidates(verse).length > 0;
    }

    function isModeSupportedForVerse(mode, verse, capabilities) {
        // Language-independent: the item bank ships its own verse text, so this
        // does not depend on the translation capability table.
        if (mode === 'need_comparison') {
            return typeof window !== 'undefined' && !!window.NeedQuizMode && window.NeedQuizMode.isReady();
        }
        const caps = capabilities || getCurrentLanguageCapabilities();
        if (!caps.supportedQuizModes || caps.supportedQuizModes[mode] !== true) {
            return false;
        }

        switch (mode) {
            case 'first_letter':
                if (isJapanese()) {
                    return caps.supportsFirstLetterQuiz === true && hasJapaneseFirstKanaQuizData(verse);
                }
                return caps.supportsFirstLetterQuiz === true;
            case 'missing_word':
                return hasMissingWordQuizData(verse) || caps.supportsAutoMissingWord === true;
            case 'category_match':
                return hasCategoryMatchQuizData(verse) || autoGenerateCategoryMatch(verse) !== null;
            case 'true_false':
                return hasTrueFalseQuizData(verse) || autoGenerateTrueFalse(verse) !== null;
            case 'cloze':
                return hasClozeQuizData(verse) || caps.supportsAutoCloze === true;
            case 'need_comparison':
                return typeof window !== 'undefined' && window.NeedQuizMode && window.NeedQuizMode.isReady();
            default:
                return false;
        }
    }

    // --- Mode Selection ---
    // Uses quizSettings (global from index.html) to pick a mode via cumulative probability
    function selectMode(verse) {
        const settings = (typeof quizSettings !== 'undefined') ? quizSettings
            : { firstLetter: 20, missingWord: 20, categoryMatch: 15, trueFalse: 10, cloze: 15, needComparison: 20 };
        const capabilities = getCurrentLanguageCapabilities();
        const allowedModes = getAllowedQuizModes();


        const weightedModes = QUIZ_MODE_DEFINITIONS
            .map(function(def) {
                return {
                    mode: def.mode,
                    weight: settings[def.settingKey] || 0
                };
            })
            .filter(function(def) {
                return allowedModes.indexOf(def.mode) !== -1 &&
                    def.weight > 0 && isModeSupportedForVerse(def.mode, verse, capabilities);
            });
        const availableModes = weightedModes.length > 0
            ? weightedModes
            : QUIZ_MODE_DEFINITIONS
                .filter(function(def) {
                    return allowedModes.indexOf(def.mode) !== -1 &&
                        isModeSupportedForVerse(def.mode, verse, capabilities);
                })
                .map(function(def) { return { mode: def.mode, weight: 1 }; });

        if (availableModes.length === 0) {
            return allowedModes[0] || 'category_match';
        }

        const totalWeight = availableModes.reduce(function(sum, def) { return sum + def.weight; }, 0);
        let roll = Math.random() * totalWeight;
        for (let i = 0; i < availableModes.length; i++) {
            roll -= availableModes[i].weight;
            if (roll < 0) {
                return availableModes[i].mode;
            }
        }

        return availableModes[0].mode;
    }

    // --- Auto-generation helpers for custom verses without quizData ---

    const STOP_WORDS = new Set([
        'the', 'and', 'for', 'that', 'this', 'with', 'from', 'have', 'been',
        'their', 'would', 'could', 'which', 'about', 'after', 'before', 'into',
        'through', 'under', 'these', 'those', 'your', 'will', 'shall', 'when',
        'where', 'what', 'there', 'then', 'than', 'them', 'they', 'some', 'such',
        'only', 'also', 'just', 'even', 'more', 'most', 'very', 'much', 'many',
        'not', 'but', 'all', 'are', 'was', 'were', 'has', 'had', 'his', 'her',
        'who', 'how', 'its', 'our', 'you', 'him', 'she', 'may', 'can', 'did',
        'unto', 'upon', 'hath', 'doth', 'art', 'thy', 'thee', 'thou', 'mine',
        'thine', 'saith', 'said', 'came', 'come', 'gone', 'went', 'made'
    ]);

    // Common biblical words to use as fallback distractors
    const BIBLICAL_WORDS = [
        'righteousness', 'salvation', 'mercy', 'grace', 'truth', 'spirit',
        'heaven', 'earth', 'glory', 'peace', 'strength', 'light', 'darkness',
        'faith', 'hope', 'love', 'wisdom', 'power', 'blessed', 'eternal',
        'covenant', 'promise', 'kingdom', 'temple', 'praise', 'worship'
    ];

    function getSignificantWords(text) {
        return text.split(/\s+/)
            .map(function (w) { return w.replace(/[.,;:!?'"()-]/g, ''); })
            .filter(function (w) { return w.length >= 5 && !STOP_WORDS.has(w.toLowerCase()); });
    }

    function autoGenerateMissingWord(verse) {
        var words = verse.Text.split(/\s+/);
        var candidates = [];

        for (var i = 0; i < words.length; i++) {
            var clean = words[i].replace(/[.,;:!?'"()-]/g, '');
            if (clean.length >= 5 && !STOP_WORDS.has(clean.toLowerCase())) {
                candidates.push({ word: clean, index: i });
            }
        }

        if (candidates.length === 0) return null;

        // Pick a random significant word
        var picked = candidates[Math.floor(Math.random() * candidates.length)];
        var question = words.slice();
        question[picked.index] = '_____';

        // Build distractors from other verses or biblical words
        var distractors = [];
        var usedWords = new Set([picked.word.toLowerCase()]);

        // Try to get words from other verses in organizedVerses
        if (typeof organizedVerses !== 'undefined') {
            var allCategories = Object.keys(organizedVerses);
            for (var c = 0; c < allCategories.length && distractors.length < 3; c++) {
                var catVerses = organizedVerses[allCategories[c]];
                if (!catVerses) continue;
                for (var v = 0; v < catVerses.length && distractors.length < 3; v++) {
                    var sigWords = getSignificantWords(catVerses[v].Text);
                    for (var w = 0; w < sigWords.length && distractors.length < 3; w++) {
                        if (!usedWords.has(sigWords[w].toLowerCase())) {
                            usedWords.add(sigWords[w].toLowerCase());
                            distractors.push(sigWords[w]);
                        }
                    }
                }
            }
        }

        // Fill remaining from biblical words
        for (var b = 0; b < BIBLICAL_WORDS.length && distractors.length < 3; b++) {
            if (!usedWords.has(BIBLICAL_WORDS[b])) {
                distractors.push(BIBLICAL_WORDS[b]);
            }
        }

        var options = distractors.slice(0, 3).concat([picked.word]).sort(function () { return Math.random() - 0.5; });

        return {
            question: question.join(' '),
            answer: picked.word,
            options: options
        };
    }

    // --- Quiz data hygiene -------------------------------------------------

    function stripOptionEdges(value) {
        return String(value == null ? '' : value)
            .replace(/^[\s"'\u201c\u201d\u2018\u2019(\[]+/, '')
            .replace(/[\s"'\u201c\u201d\u2018\u2019)\],.!?;:]+$/, '')
            .trim();
    }

    function normalizeOptionCase(value, answer) {
        const text = stripOptionEdges(value);
        const cleanAnswer = stripOptionEdges(answer);
        if (!text || !cleanAnswer) return text;
        if (/^[A-Z]/.test(cleanAnswer)) {
            return text.charAt(0).toUpperCase() + text.slice(1);
        }
        return text.charAt(0).toLowerCase() + text.slice(1);
    }

    function normalizedWord(value) {
        return String(value == null ? '' : value).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    }

    function answerLooksBroken(answer, verseText) {
        const clean = stripOptionEdges(answer);
        if (!clean) return true;
        // AI data occasionally glues two words together ("wisdomDon't").
        if (/[a-z][A-Z]/.test(clean) && clean.length > 6) return true;
        const verse = normalizedWord(verseText);
        return verse.length > 0 && !verse.includes(normalizedWord(clean));
    }

    /**
     * The source data often stored "I will not be _____ What..." because the
     * blank swallowed the full stop. Put the punctuation back after the blank
     * when the verse shows the answer followed by punctuation.
     */
    function repairBlankPunctuation(question, verseText, answer) {
        if (!question) return question;
        let repaired = String(question);

        const clean = stripOptionEdges(answer);
        if (verseText && clean) {
            const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const match = String(verseText).match(new RegExp(escaped + '([.,!?;:])', 'u'));
            if (match) {
                repaired = repaired.replace(
                    /_{3,}(?!\s*(?:[.,!?;:]|[\u201d"\u2019']\s*[.,!?;:]))/,
                    '_____' + match[1]
                );
            }
        }

        // If the answer was quoted ("Heal"), the opening quote was swallowed
        // with the answer. Put it back before the blank so the verse reads right.
        const leadingQuote = String(answer || '').match(/^\s*([\u201c"\u2018'])/);
        if (leadingQuote) {
            repaired = repaired.replace(
                /(^|[\s(])(?![\u201c"\u2018'])(_{3,})/,
                '$1' + leadingQuote[1] + '$2'
            );
        }

        return repaired;
    }

    /**
     * Content-word cloze: hide significant words spread through the verse
     * instead of always blanking the opening words. Stage 2 of Verse Focus
     * used to ask players to reconstruct "But he who"; this asks for the words
     * that carry the meaning.
     */
    function autoGenerateContentCloze(text, hiddenCount) {
        if (typeof text !== 'string' || !text.trim()) return null;
        const words = text.trim().split(/\s+/);
        const requested = Math.max(1, Number(hiddenCount) || 1);
        const all = [];
        words.forEach(function (word, index) {
            const clean = word.replace(/[^\p{L}\p{N}]/gu, '');
            if (!clean || !/[\p{L}]/u.test(clean)) return;
            const lower = clean.toLowerCase();
            const isPrimary = clean.length >= 4 && !STOP_WORDS.has(lower) && !CLOZE_STOP_WORDS.includes(lower);
            const isSecondary = clean.length >= 3 && !STOP_WORDS.has(lower) && !CLOZE_STOP_WORDS.includes(lower);
            const isTertiary = clean.length >= 2 && !['a','an','the','of','to','in','is','he','we','it','as','at','by','on','or','be','do','so','if','my','me','us','no','up'].includes(lower);
            if (!isTertiary) return;
            all.push({
                index: index,
                clean: clean,
                score: (isPrimary ? 100 : (isSecondary ? 50 : 0)) + clean.length
            });
        });

        if (all.length === 0) return null;

        const chosen = all.slice()
            .sort(function (a, b) { return b.score - a.score || a.index - b.index; })
            .slice(0, Math.min(requested, all.length))
            .sort(function (a, b) { return a.index - b.index; });

        const questionWords = words.slice();
        const answers = [];
        chosen.forEach(function (entry) {
            const original = words[entry.index];
            const trailing = original.match(/[^\p{L}\p{N}]+$/u);
            questionWords[entry.index] = '_____' + (trailing ? trailing[0] : '');
            answers.push(entry.clean);
        });

        return {
            question: questionWords.join(' '),
            answers: answers,
            hiddenWordCount: answers.length
        };
    }

    function autoGenerateCategoryMatch(verse) {
        var allQualities = (typeof ALL_QUALITIES !== 'undefined' && ALL_QUALITIES.length > 0) ? ALL_QUALITIES : [];
        if (allQualities.length < 2) return null;

        var others = allQualities.filter(function (q) { return q !== verse.Category; });
        // Shuffle and pick 2
        for (var i = others.length - 1; i > 0; i--) {
            var j = Math.floor(Math.random() * (i + 1));
            var tmp = others[i]; others[i] = others[j]; others[j] = tmp;
        }

        return {
            // Keep canonical category keys in quiz data and localize only at render time.
            correctCategory: verse.Category,
            distractors: others.slice(0, 2)
        };
    }

    function autoGenerateTrueFalse(verse) {
        var allQualities = (typeof ALL_QUALITIES !== 'undefined' && ALL_QUALITIES.length > 0) ? ALL_QUALITIES : [];
        var falseCategory = verse.Category;
        var others = allQualities.filter(function (q) { return q !== verse.Category; });
        if (others.length > 0) {
            falseCategory = others[Math.floor(Math.random() * others.length)];
        }

        // Generate false reference: same book, different chapter:verse
        var refParts = verse.Reference.match(/^(.+?)\s+(\d+):(\d+)$/);
        var falseReference = verse.Reference;
        if (refParts) {
            var book = refParts[1];
            var chapter = parseInt(refParts[2], 10);
            var verseNum = parseInt(refParts[3], 10);
            var newChapter = chapter + Math.floor(Math.random() * 3) + 1;
            var newVerse = Math.max(1, verseNum + Math.floor(Math.random() * 10) - 5);
            falseReference = book + ' ' + newChapter + ':' + newVerse;
        }

        return {
            falseCategory: falseCategory,
            falseReference: falseReference
        };
    }

    // --- Korean Syllable Helpers ---

    var KOREAN_STOP_WORDS = new Set([
        '은', '는', '이', '가', '을', '를', '에', '의', '도', '와', '과',
        '로', '께', '에서', '에게', '으로', '서', '만', '도', '하', '것',
        '그', '이', '저', '네', '우리', '너희'
    ]);

    function isKorean() {
        return typeof I18n !== 'undefined' && I18n.getLang() === 'kr';
    }

    function isHangulSyllableChar(ch) {
        var code = ch.charCodeAt(0);
        return code >= 0xAC00 && code <= 0xD7A3;
    }

    function stripKoreanEdgePunctuation(token) {
        return token.replace(/^[.,;:!?'"()\[\]{}「」『』""''·…]+/, '')
                     .replace(/[.,;:!?'"()\[\]{}「」『』""''·…]+$/, '');
    }

    function extractLeadingSyllable(token) {
        var cleaned = stripKoreanEdgePunctuation(token);
        if (!cleaned) return '';
        if (isHangulSyllableChar(cleaned.charAt(0))) {
            return cleaned.charAt(0);
        }
        return cleaned.charAt(0);
    }

    function getKoreanQuizWords(text) {
        var tokens = text.split(/\s+/);
        var candidates = [];
        for (var i = 0; i < tokens.length; i++) {
            var cleaned = stripKoreanEdgePunctuation(tokens[i]);
            if (!cleaned) continue;
            if (cleaned.length < 2) continue;
            if (/^\d+$/.test(cleaned)) continue;
            if (KOREAN_STOP_WORDS.has(cleaned)) continue;
            var hangulCount = 0;
            for (var c = 0; c < cleaned.length; c++) {
                if (isHangulSyllableChar(cleaned.charAt(c))) hangulCount++;
            }
            if (hangulCount >= 2) {
                candidates.push({ word: cleaned, index: i, originalToken: tokens[i] });
            }
        }
        return candidates;
    }

    function selectKoreanQuizCandidates(text, count) {
        var candidates = getKoreanQuizWords(text);
        if (candidates.length === 0) return [];
        for (var i = candidates.length - 1; i > 0; i--) {
            var j = Math.floor(Math.random() * (i + 1));
            var tmp = candidates[i]; candidates[i] = candidates[j]; candidates[j] = tmp;
        }
        return candidates.slice(0, Math.min(count, candidates.length));
    }

    function buildKoreanSyllablePool(text) {
        var pool = new Set();
        var candidates = getKoreanQuizWords(text);
        for (var i = 0; i < candidates.length; i++) {
            pool.add(extractLeadingSyllable(candidates[i].word));
        }
        if (typeof organizedVerses !== 'undefined') {
            var allCats = Object.keys(organizedVerses);
            for (var c = 0; c < allCats.length; c++) {
                var catVerses = organizedVerses[allCats[c]];
                if (!catVerses) continue;
                for (var v = 0; v < catVerses.length && pool.size < 60; v++) {
                    var verseWords = getKoreanQuizWords(catVerses[v].Text);
                    for (var w = 0; w < verseWords.length && pool.size < 60; w++) {
                        pool.add(extractLeadingSyllable(verseWords[w].word));
                    }
                }
            }
        }
        var result = [];
        pool.forEach(function(s) { if (s) result.push(s); });
        return result;
    }

    function generateKoreanFirstSyllableData(text) {
        var selected = selectKoreanQuizCandidates(text, 2);
        if (selected.length < 2) return [null, null, null];

        var words = text.split(/\s+/);
        var syllables = [];
        for (var i = 0; i < selected.length; i++) {
            syllables.push(extractLeadingSyllable(selected[i].word));
        }
        var correctAnswer = syllables.join('');

        var blankTokens = new Set(selected.map(function(s) { return s.index; }));
        var testVerse = '';
        for (var i = 0; i < words.length; i++) {
            if (blankTokens.has(i)) {
                testVerse += '______ ';
            } else {
                testVerse += words[i] + ' ';
            }
        }
        testVerse = testVerse.trim();

        var pool = buildKoreanSyllablePool(text);
        var options = [correctAnswer];
        var attempts = 0;
        while (options.length < 4 && attempts < 50) {
            var s1 = pool[Math.floor(Math.random() * pool.length)];
            var s2 = pool[Math.floor(Math.random() * pool.length)];
            if (!s1 || !s2) { attempts++; continue; }
            var combo = s1 + s2;
            if (combo !== correctAnswer && options.indexOf(combo) === -1) {
                options.push(combo);
            }
            attempts++;
        }
        options.sort(function() { return Math.random() - 0.5; });
        return [testVerse, correctAnswer, options];
    }

    function generateKoreanClozeData(text) {
        var selected = selectKoreanQuizCandidates(text, 2);
        if (selected.length < 2) selected = selectKoreanQuizCandidates(text, 1);
        if (selected.length === 0) return null;

        selected.sort(function(a, b) { return a.index - b.index; });

        var words = text.split(/\s+/);
        var questionParts = [];
        var lastIdx = 0;
        for (var i = 0; i < selected.length; i++) {
            questionParts.push(words.slice(lastIdx, selected[i].index).join(' '));
            questionParts.push('_____');
            lastIdx = selected[i].index + 1;
        }
        questionParts.push(words.slice(lastIdx).join(' '));

        return {
            question: questionParts.join(' ').trim(),
            answers: selected.map(function(s) { return s.word; })
        };
    }

    function generateKoreanSyllableOptions(correctSyllable, pool) {
        if (!pool || pool.length === 0) return [correctSyllable];
        var options = [correctSyllable];
        var shuffled = pool.slice();
        for (var i = shuffled.length - 1; i > 0; i--) {
            var j = Math.floor(Math.random() * (i + 1));
            var tmp = shuffled[i]; shuffled[i] = shuffled[j]; shuffled[j] = tmp;
        }
        for (var i = 0; i < shuffled.length && options.length < 6; i++) {
            if (shuffled[i] !== correctSyllable && options.indexOf(shuffled[i]) === -1) {
                options.push(shuffled[i]);
            }
        }
        options.sort(function() { return Math.random() - 0.5; });
        return options;
    }

    function replaceFirstOccurrence(text, search, replacement) {
        if (typeof text !== 'string' || typeof search !== 'string' || !search) return text;
        var idx = text.indexOf(search);
        if (idx === -1) return text;
        return text.slice(0, idx) + replacement + text.slice(idx + search.length);
    }

    function buildJapaneseKanaPool(verse) {
        var pool = new Set();

        function addFromVerse(sourceVerse) {
            var candidates = getJapaneseFirstKanaCandidates(sourceVerse);
            for (var i = 0; i < candidates.length && pool.size < 80; i++) {
                var kana = extractJapaneseFirstKana(candidates[i].reading);
                if (kana) pool.add(kana);
            }
        }

        addFromVerse(verse);
        if (typeof organizedVerses !== 'undefined') {
            var allCats = Object.keys(organizedVerses);
            for (var c = 0; c < allCats.length && pool.size < 80; c++) {
                var catVerses = organizedVerses[allCats[c]];
                if (!catVerses) continue;
                for (var v = 0; v < catVerses.length && pool.size < 80; v++) {
                    addFromVerse(catVerses[v]);
                }
            }
        }

        if (pool.size < 8) {
            ['あ', 'い', 'う', 'え', 'お', 'か', 'さ', 'た', 'な', 'は', 'ま', 'や', 'ら', 'わ'].forEach(function(kana) {
                pool.add(kana);
            });
        }

        var result = [];
        pool.forEach(function(kana) { result.push(kana); });
        return result;
    }

    function generateJapaneseFirstKanaData(verse) {
        var candidates = getJapaneseFirstKanaCandidates(verse);
        if (candidates.length === 0) return [null, null, null];

        var shuffled = candidates.slice();
        for (var i = shuffled.length - 1; i > 0; i--) {
            var j = Math.floor(Math.random() * (i + 1));
            var tmp = shuffled[i]; shuffled[i] = shuffled[j]; shuffled[j] = tmp;
        }

        var selected = shuffled.slice(0, Math.min(2, shuffled.length));
        if (selected.length === 0) return [null, null, null];

        var promptText = verse.Text;
        var answerParts = [];
        for (var s = 0; s < selected.length; s++) {
            promptText = replaceFirstOccurrence(promptText, selected[s].surface, '______');
            answerParts.push(extractJapaneseFirstKana(selected[s].reading));
        }

        var correctAnswer = answerParts.join('');
        if (!correctAnswer) return [null, null, null];

        var pool = buildJapaneseKanaPool(verse);
        var options = [correctAnswer];
        var attempts = 0;
        while (options.length < 4 && attempts < 80) {
            var distractorParts = [];
            for (var p = 0; p < answerParts.length; p++) {
                distractorParts.push(pool[Math.floor(Math.random() * pool.length)]);
            }
            var distractor = distractorParts.join('');
            if (distractor && distractor !== correctAnswer && options.indexOf(distractor) === -1) {
                options.push(distractor);
            }
            attempts++;
        }

        options.sort(function() { return Math.random() - 0.5; });
        return [promptText, correctAnswer, options];
    }

    // --- Quiz Generators ---

    // 1. First Letter mode (original logic from processVerse/generateQuiz)
    function generateFirstLetterQuiz(verse) {
        if (isKorean()) {
            const result = generateKoreanFirstSyllableData(verse.Text);
            const koreanTestVerse = result[0];
            const koreanFirstLettersStr = result[1];
            const koreanOptions = result[2];
            if (!koreanTestVerse) return null;

            return {
                mode: 'first_letter',
                promptText: koreanTestVerse,
                questionLabel: typeof t === 'function' ? t('quiz.firstLetters') : 'First letters of missing words:',
                options: koreanOptions.map(function (opt) {
                    return { text: opt, isCorrect: opt === koreanFirstLettersStr };
                }),
                correctAnswer: koreanFirstLettersStr
            };
        }

        if (isJapanese()) {
            const result = generateJapaneseFirstKanaData(verse);
            const japaneseTestVerse = result[0];
            const japaneseFirstKana = result[1];
            const japaneseOptions = result[2];
            if (!japaneseTestVerse) return null;

            return {
                mode: 'first_letter',
                promptText: japaneseTestVerse,
                questionLabel: typeof t === 'function' ? t('quiz.firstKana') : 'Choose the first kana of the missing words:',
                options: japaneseOptions.map(function (opt) {
                    return { text: opt, isCorrect: opt === japaneseFirstKana };
                }),
                correctAnswer: japaneseFirstKana
            };
        }

        const [testVerse, firstLettersStr, options] = generateFirstLetterData(verse.Text);
        if (!testVerse) return null;

        return {
            mode: 'first_letter',
            promptText: testVerse,
            questionLabel: typeof t === 'function' ? t('quiz.firstLetters') : 'First letters of missing words:',
            options: options.map(function (opt) {
                return { text: opt, isCorrect: opt === firstLettersStr };
            }),
            correctAnswer: firstLettersStr
        };
    }

    function processVerse(originalVerse, iCount) {
        const words = originalVerse.split(' ');
        if (words.length < iCount) {
            iCount = words.length;
        }
        if (words.length >= iCount) {
            const shuffledIndices = Array.from(Array(words.length).keys());
            for (let i = shuffledIndices.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [shuffledIndices[i], shuffledIndices[j]] = [shuffledIndices[j], shuffledIndices[i]];
            }

            let testVerse = '';
            let firstLettersOfMissingWords = '';
            let selectedCount = 0;

            for (let i = 0; i < words.length; i++) {
                const word = words[i];
                if (word.length >= 5 && selectedCount < iCount && shuffledIndices.includes(i)) {
                    testVerse += '-'.repeat(word.length) + ' ';
                    firstLettersOfMissingWords += word[0].toUpperCase();
                    selectedCount++;
                } else {
                    testVerse += word + ' ';
                }
            }

            return [testVerse.trim(), firstLettersOfMissingWords];
        }
        return ['', ''];
    }

    function generateFirstLetterData(verse) {
        const [testVerse, firstLetters] = processVerse(verse, 2);
        if (!testVerse) return ['', '', []];

        const distractors = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'r', 's', 't', 'u', 'v', 'w', 'y'];
        const options = [firstLetters];

        for (let i = 0; i < 2; i++) {
            const letter1 = distractors[Math.floor(Math.random() * distractors.length)];
            const letter2 = distractors[Math.floor(Math.random() * distractors.length)];
            options.push(letter1.toUpperCase() + letter2.toUpperCase());
        }

        if (Math.random() < 0.5) {
            const letter1 = distractors[Math.floor(Math.random() * distractors.length)];
            const letter2 = distractors[Math.floor(Math.random() * distractors.length)];
            options.push(letter1.toUpperCase() + letter2.toUpperCase());
        } else {
            const correctLetter = firstLetters[0];
            let randomLetter;
            do {
                randomLetter = distractors[Math.floor(Math.random() * distractors.length)];
            } while (randomLetter === firstLetters[1].toLowerCase());
            options.push(correctLetter.toUpperCase() + randomLetter.toUpperCase());
        }

        const shuffledOptions = [...options].sort(() => Math.random() - 0.5);
        return [testVerse, firstLetters, shuffledOptions];
    }

    // 2. Missing Word mode (uses AI-generated quizData.missingWord or auto-generates)
    function generateMissingWordQuiz(verse) {
        let qd = verse.quizData && verse.quizData.missingWord;
        const canAutoGenerate = getCurrentLanguageCapabilities().supportsAutoMissingWord;

        if (!qd || !qd.answer || !qd.options || !qd.question) {
            if (!canAutoGenerate) return null;
            qd = autoGenerateMissingWord(verse);
            if (!qd) return null;
        } else if (answerLooksBroken(qd.answer, verse.Text)) {
            // The AI data glued words together or no longer matches the verse.
            const generated = canAutoGenerate ? autoGenerateMissingWord(verse) : null;
            if (!generated) return null;
            qd = generated;
        }

        const answer = stripOptionEdges(qd.answer);
        let options = (qd.options || [])
            .map(function (opt) { return normalizeOptionCase(opt, answer); })
            .filter(Boolean);

        // Remove duplicates created by stripping quotes/punctuation.
        const seen = new Set();
        options = options.filter(function (opt) {
            const key = opt.toLowerCase();
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });

        if (options.length < 2) {
            if (!canAutoGenerate) return null;
            const generated = autoGenerateMissingWord(verse);
            if (!generated) return null;
            qd = generated;
            options = qd.options.map(function (opt) { return normalizeOptionCase(opt, qd.answer); });
        }

        const correctAnswer = stripOptionEdges(qd.answer);
        return {
            mode: 'missing_word',
            promptText: repairBlankPunctuation(qd.question, verse.Text, qd.answer),
            questionLabel: typeof t === 'function' ? t('quiz.missingWord') : 'Fill in the missing word:',
            options: options.map(function (opt) {
                return { text: opt, isCorrect: opt.toLowerCase() === correctAnswer.toLowerCase() };
            }),
            correctAnswer: correctAnswer
        };
    }

    // 3. Category Match mode (uses quizData.categoryMatch or auto-generates)
    function generateCategoryMatchQuiz(verse) {
        let qd = verse.quizData && verse.quizData.categoryMatch;
        if (!qd || !qd.correctCategory || !qd.distractors) {
            qd = autoGenerateCategoryMatch(verse);
            if (!qd) return null;
        }

        const correctCategoryKey = getCategoryKey(qd.correctCategory);
        const optionEntries = [...qd.distractors.slice(0, 2), qd.correctCategory]
            .map(function(categoryValue) {
                return {
                    key: getCategoryKey(categoryValue),
                    text: displayCategory(categoryValue)
                };
            })
            .sort(function() { return Math.random() - 0.5; });

        return {
            mode: 'category_match',
            promptText: verse.Text,
            questionLabel: typeof t === 'function' ? t('quiz.categoryMatch') : 'Which quality does this verse teach?',
            options: optionEntries.map(function (opt) {
                return { text: opt.text, isCorrect: opt.key === correctCategoryKey };
            }),
            correctAnswer: displayCategory(qd.correctCategory)
        };
    }

    // Comprehension banks (data/true-false/*.json) replace the old
    // reference/category true-false questions when available.
    function canUseTrueFalseBank(verse) {
        if (typeof window === 'undefined' || !window.TrueFalseBank || !window.TrueFalseBank.isReady()) {
            return false;
        }
        try {
            if (typeof I18n !== 'undefined' && typeof I18n.getLang === 'function' && I18n.getLang() !== 'en') {
                return false;
            }
        } catch (err) {
            // If i18n is unavailable, assume English.
        }
        // Never replace a mission focus test or a fight-specific verse.
        if (missionFinalFocusTest || missionQuizRuntime.currentFightNumber > 0) return false;
        if (verse && verse.isMissionFocusVerse) return false;
        return true;
    }

    function buildBankTrueFalseQuiz(question) {
        const bankVerse = question && question.supportingVerses && question.supportingVerses[0];
        if (!bankVerse || !question.statement) return null;

        const isTrue = question.answer === true;
        const trueLabel = typeof t === 'function' ? t('quiz.trueFalse') : 'TRUE';
        const falseLabel = typeof t === 'function' ? t('quiz.falseOption') : 'FALSE';

        return {
            mode: 'true_false',
            promptText: bankVerse.text,
            questionLabel: 'True or false?',
            options: [
                { text: trueLabel, isCorrect: isTrue },
                { text: falseLabel, isCorrect: !isTrue }
            ],
            correctAnswer: isTrue ? trueLabel : falseLabel,
            verseReference: bankVerse.reference,
            verseText: bankVerse.text,
            contentCategory: question.category,
            answerRevealText: bankVerse.text,
            bankQuestion: true,
            bankId: question.id,
            bankStatement: question.statement,
            bankExplanation: question.explanation,
            bankEvidence: question.evidence,
            bankAnswer: isTrue,
            bankDifficulty: question.difficulty,
            bankTrapType: question.trapType,
            bankTags: question.tags,
            showBankReveal: false,
            userWasCorrect: null,
            verseWordCount: bankVerse.text.trim().split(/\s+/).length
        };
    }

    // 4. True/False mode (uses a comprehension bank, quizData.trueFalse, or auto-generates)
    function generateTrueFalseQuiz(verse) {
        if (canUseTrueFalseBank(verse)) {
            const category = vQuality || (verse && verse.Category);
            const bankQuestion = window.TrueFalseBank.pick(category);
            if (bankQuestion) {
                const bankQuiz = buildBankTrueFalseQuiz(bankQuestion);
                if (bankQuiz) return bankQuiz;
            }
        }

        let qd = verse.quizData && verse.quizData.trueFalse;
        if (!qd) {
            qd = autoGenerateTrueFalse(verse);
            if (!qd) return null;
        }

        // 50% chance: show correct info, 50% chance: show false info
        const showCorrect = Math.random() < 0.5;

        let claim, isTrue;
        // Randomly pick whether to test reference or category
        if (Math.random() < 0.5) {
            // Test reference
            const ref = showCorrect ? verse.Reference : (qd.falseReference || verse.Reference);
            claim = typeof t === 'function' ? t('game.verseIs', ref) : ('This verse is ' + ref);
            isTrue = showCorrect;
        } else {
            // Test category
            const cat = showCorrect ? verse.Category : (qd.falseCategory || verse.Category);
            claim = typeof t === 'function'
                ? t('game.verseIsAbout', displayCategory(cat))
                : ('This verse is about ' + displayCategory(cat));
            isTrue = showCorrect;
        }

        return {
            mode: 'true_false',
            promptText: verse.Text,
            questionLabel: claim,
            options: [
                { text: typeof t === 'function' ? t('quiz.trueFalse') : 'TRUE', isCorrect: isTrue },
                { text: typeof t === 'function' ? t('quiz.falseOption') : 'FALSE', isCorrect: !isTrue }
            ],
            correctAnswer: isTrue ? (typeof t === 'function' ? t('quiz.trueFalse') : 'TRUE') : (typeof t === 'function' ? t('quiz.falseOption') : 'FALSE')
        };
    }

    // 5. Cloze mode (progressive fill-in-the-blank)
    const CLOZE_DISTRACTORS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'R', 'S', 'T', 'U', 'V', 'W', 'Y'];
    const CLOZE_STOP_WORDS = ['that', 'this', 'with', 'from', 'have', 'been', 'their', 'would', 'could', 'which', 'about', 'after', 'before', 'being', 'into', 'through', 'during', 'between', 'under', 'other', 'these', 'those', 'your', 'will', 'shall', 'when', 'where', 'what', 'there', 'then', 'than', 'them', 'they', 'some', 'such', 'only', 'also', 'just', 'even', 'more', 'most', 'very', 'much', 'many', 'first', 'last', 'long', 'great', 'little', 'own', 'good', 'made', 'time', 'said', 'like', 'back', 'each', 'make', 'take', 'come', 'came', 'over', 'upon', 'every', 'both', 'does', 'done', 'down', 'again', 'away', 'here', 'still', 'well', 'were', 'thought', 'called', 'should'];

    function playClozeBeep(success) {
        try {
            const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            const oscillator = audioCtx.createOscillator();
            const gainNode = audioCtx.createGain();
            
            oscillator.connect(gainNode);
            gainNode.connect(audioCtx.destination);
            
            oscillator.type = 'sine';
            oscillator.frequency.value = success ? 880 : 220;
            gainNode.gain.value = 0.1;
            
            oscillator.start();
            gainNode.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + (success ? 0.15 : 0.3));
            oscillator.stop(audioCtx.currentTime + (success ? 0.15 : 0.3));
        } catch (e) {
            // Audio not supported
        }
    }

    function generateClozeLetterOptions(correctWord, syllablePool) {
        if (isKorean()) {
            var correctSyllable = extractLeadingSyllable(correctWord);
            var pool = syllablePool || buildKoreanSyllablePool('');
            return generateKoreanSyllableOptions(correctSyllable, pool);
        }

        const correctLetter = correctWord.charAt(0).toUpperCase();
        const options = [correctLetter];
        
        const availableDistractors = CLOZE_DISTRACTORS.filter(function(l) {
            return l !== correctLetter;
        });
        
        for (let i = availableDistractors.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [availableDistractors[i], availableDistractors[j]] = [availableDistractors[j], availableDistractors[i]];
        }
        
        for (let i = 0; i < 5 && i < availableDistractors.length; i++) {
            options.push(availableDistractors[i]);
        }
        
        return options.sort(function() { return Math.random() - 0.5; });
    }

    function autoGenerateCloze(text) {
        if (isKorean()) {
            return generateKoreanClozeData(text);
        }

        const words = text.split(/\s+/);
        const candidates = [];
        
        for (let i = 0; i < words.length; i++) {
            const word = words[i].replace(/[.,!?;:'"()-]/g, '');
            const lowerWord = word.toLowerCase();
            
            if (word.length >= 4 && 
                !CLOZE_STOP_WORDS.includes(lowerWord) &&
                /^[a-zA-Z]+$/.test(word)) {
                candidates.push({ word: word, index: i });
            }
        }
        
        if (candidates.length < 2) {
            return null;
        }
        
        // Shuffle and pick 2
        for (let i = candidates.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
        }
        
        const selected = candidates.slice(0, 2);
        selected.sort(function(a, b) { return a.index - b.index; });
        
        // Create question with blanks
        let questionParts = [];
        let lastIdx = 0;
        for (let i = 0; i < selected.length; i++) {
            const wordData = selected[i];
            const wordsUpTo = words.slice(lastIdx, wordData.index);
            questionParts.push(wordsUpTo.join(' '));
            // Keep the punctuation that belonged to the hidden word, otherwise
            // prompts read "I will not be _____ What can man do to me?".
            const originalWord = words[wordData.index] || '';
            const trailing = originalWord.match(/[^\p{L}\p{N}]+$/u);
            questionParts.push('_____' + (trailing ? trailing[0] : ''));
            lastIdx = wordData.index + 1;
        }
        questionParts.push(words.slice(lastIdx).join(' '));
        
        return {
            question: questionParts.join(' ').trim(),
            answers: selected.map(function(s) { return s.word; })
        };
    }

    function autoGenerateProgressiveStartCloze(text, progression, fightNumber) {
        if (typeof text !== 'string' || !text.trim()) return null;
        const words = text.trim().split(/\s+/);
        const initialWords = Math.max(1, Number(progression.initialWords) || 2);
        const additionalWords = Math.max(1, Number(progression.additionalWordsPerFight) || 1);
        const requestedWords = initialWords + (Math.max(1, fightNumber || 1) - 1) * additionalWords;
        const configuredMaximum = Number(progression.maximumWords);
        const maximumWords = Number.isInteger(configuredMaximum) && configuredMaximum > 0
            ? configuredMaximum
            : words.length;
        const hiddenCount = Math.min(words.length, maximumWords, requestedWords);
        const answers = [];
        const questionWords = words.map(function(word, index) {
            if (index >= hiddenCount) return word;
            const answer = word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
            if (!answer) return word;
            answers.push(answer);
            const trailing = word.match(/[^\p{L}\p{N}]+$/u);
            return '_____' + (trailing ? trailing[0] : '');
        });

        if (answers.length === 0) return null;
        return {
            question: questionWords.join(' '),
            answers: answers,
            hiddenWordCount: answers.length
        };
    }

    function generateClozeQuiz(verse, clozeOverride) {
        let qd = verse.quizData && verse.quizData.cloze;
        const combatQuiz = getMissionCombatQuizConfig();
        const progression = combatQuiz && combatQuiz.progressiveStartCloze;

        if (clozeOverride && clozeOverride.contentWords && Number.isInteger(clozeOverride.hiddenWords)) {
            // Verse Focus: hide meaningful words, never a prefix of "But he who".
            const contentCloze = autoGenerateContentCloze(verse.Text, clozeOverride.hiddenWords);
            if (contentCloze) qd = contentCloze;
        } else if (clozeOverride && Number.isInteger(clozeOverride.hiddenWords)) {
            const forcedProgression = autoGenerateProgressiveStartCloze(verse.Text, {
                initialWords: clozeOverride.hiddenWords,
                additionalWordsPerFight: 1,
                maximumWords: clozeOverride.hiddenWords
            }, 1);
            if (forcedProgression) qd = forcedProgression;
        } else if (progression && progression.enabled !== false) {
            const generatedProgression = autoGenerateProgressiveStartCloze(
                verse.Text,
                progression,
                missionQuizRuntime.currentFightNumber || 1
            );
            if (generatedProgression) qd = generatedProgression;
        }

        if (!qd || !qd.question || !qd.answers || qd.answers.length === 0) {
            if (!getCurrentLanguageCapabilities().supportsAutoCloze) {
                return null;
            }
            const generated = autoGenerateCloze(verse.Text);
            if (!generated) {
                return null;
            }
            qd = generated;
        }

        var syllablePool = isKorean() ? buildKoreanSyllablePool(verse.Text) : null;
        const firstWord = qd.answers[0];
        const letterOptions = generateClozeLetterOptions(firstWord, syllablePool);

        return {
            mode: 'cloze',
            promptText: qd.question,
            questionLabel: typeof t === 'function' ? t('quiz.cloze') : 'Fill in the blanks:',
            answers: qd.answers,
            verseId: verse.Id,
            currentWordIndex: 0,
            revealedWords: [],
            letterOptions: letterOptions,
            showFullAnswer: false,
            isComplete: false,
            verseText: verse.Text,
            verseReference: verse.Reference,
            progressiveHiddenWordCount: qd.hiddenWordCount || null,
            missionFightNumber: missionQuizRuntime.currentFightNumber || null,
            _koreanSyllablePool: syllablePool
        };
    }

    function generateDiscipleshipQuiz(verse) {
        if (!verse || !verse.discipleshipQuestion || !window.discipleshipMissionManager) {
            return null;
        }
        return window.discipleshipMissionManager.buildQuizFromQuestion(verse);
    }

    // Recognition tier: a situation, four candidate references, one answer.
    // The reference rows are tappable to read the verse; choosing happens in
    // that popup, so reading and answering are separate actions.
    function generateNeedComparisonQuiz(need) {
        if (typeof window === 'undefined' || !window.NeedQuizMode) return null;
        const targetNeed = need || (typeof vQuality !== 'undefined' ? vQuality : null);
        return window.NeedQuizMode.buildQuiz(targetNeed);
    }

    function buildQuizForMode(mode, verse) {
        switch (mode) {
            case 'need_comparison': return generateNeedComparisonQuiz();
            case 'missing_word': return generateMissingWordQuiz(verse);
            case 'category_match': return generateCategoryMatchQuiz(verse);
            case 'true_false': return generateTrueFalseQuiz(verse);
            case 'cloze': return generateClozeQuiz(verse);
            case 'first_letter':
            default: return generateFirstLetterQuiz(verse);
        }
    }

    function getClozeDisplayText(quiz) {
        if (!quiz || quiz.mode !== 'cloze') return '';
        
        let text = quiz.promptText;
        const blanks = text.split('_____');
        
        if (blanks.length <= 1) return text;
        
        let result = blanks[0];
        for (let i = 0; i < quiz.answers.length; i++) {
            const revealedWord = quiz.revealedWords ? quiz.revealedWords[i] : null;
            if (revealedWord) {
                result += revealedWord;
            } else {
                result += '_____';
            }
            if (i + 1 < blanks.length) {
                result += blanks[i + 1];
            }
        }
        return result;
    }

    function handleClozeLetterSelect(selectedLetter) {
        if (!currentQuiz || currentQuiz.mode !== 'cloze') return;
        if (currentQuiz.isComplete || currentQuiz.showFullAnswer) return;

        const answers = currentQuiz.answers || [];
        if (!Array.isArray(currentQuiz.revealedWords)) {
            currentQuiz.revealedWords = [];
        }
        const selected = String(selectedLetter == null ? '' : selectedLetter);

        // Accept the chosen letter for any still-hidden word, not just the next
        // one in reading order. Players often answer the word they recognize
        // first, especially when two blanks are shown.
        let matchedIndex = -1;
        for (let i = 0; i < answers.length; i++) {
            if (currentQuiz.revealedWords[i]) continue;
            const word = String(answers[i] == null ? '' : answers[i]);
            if (!word) continue;
            var isMatch;
            if (isKorean()) {
                isMatch = selected === extractLeadingSyllable(word);
            } else {
                isMatch = selected.toUpperCase() === word.charAt(0).toUpperCase();
            }
            if (isMatch) {
                matchedIndex = i;
                break;
            }
        }

        if (matchedIndex >= 0) {
            playClozeBeep(true);
            
            currentQuiz.revealedWords[matchedIndex] = answers[matchedIndex];

            let nextWordIndex = -1;
            for (let i = 0; i < answers.length; i++) {
                if (!currentQuiz.revealedWords[i]) {
                    nextWordIndex = i;
                    break;
                }
            }

            if (nextWordIndex === -1) {
                currentQuiz.currentWordIndex = answers.length;
                currentQuiz.isComplete = true;
                onClozeComplete(true);
            } else {
                currentQuiz.currentWordIndex = nextWordIndex;
                const nextWord = answers[nextWordIndex];
                currentQuiz.letterOptions = generateClozeLetterOptions(nextWord, currentQuiz._koreanSyllablePool);
            }
        } else {
            playClozeBeep(false);
            
            currentQuiz.showFullAnswer = true;
            currentQuiz.currentWordIndex = answers.length;
            currentQuiz.revealedWords = answers.slice();
            onClozeComplete(false);
        }
    }

    function onClozeComplete(success) {
        if (typeof dbg === 'function') dbg('QUIZ', `onClozeComplete success=${success} pos=(${player.x.toFixed(0)},${player.y.toFixed(0)})`);
        const verseEntry = organizedVerses[vQuality] && organizedVerses[vQuality][currentVerseIndex];
        const currentReference = currentQuiz.verseReference || (verseEntry ? verseEntry.Reference : '');
        if (isVerseFocusQuiz()) {
            handleVerseFocusAnswer(success, currentReference, currentQuiz.contentCategory || vQuality);
            return;
        }
        const finalFocusTest = currentQuiz.isMissionFinalFocusTest ? missionFinalFocusTest : null;
        const currentQualityEntries = organizedVerses[vQuality] || [];
        if (currentQualityEntries.length === 0) {
            return;
        }
        if (typeof qualityIndex[vQuality] !== 'number' || qualityIndex[vQuality] < 0) {
            qualityIndex[vQuality] = 0;
        }
        qualityIndex[vQuality] = qualityIndex[vQuality] % currentQualityEntries.length;

        if (success) {
            isAnswerCorrect = true;
            qualityIndex[vQuality] = (qualityIndex[vQuality] + 1) % currentQualityEntries.length;
            qualityTotal[vQuality] = qualityTotal[vQuality] + 1;
            console.log(vQuality + " total correct is: " + qualityTotal[vQuality]);

            // Auto-rotate quality every 3 correct answers (restricted to this level's categories)
            if (qualityTotal[vQuality] % 3 === 0) {
                const nextQuality = pickRandomLevelQuality(vQuality);
                if (nextQuality) {
                    setActiveQuality(nextQuality);
                    const nextQualityEntries = organizedVerses[vQuality] || [];
                    if (typeof qualityIndex[vQuality] !== 'number' || qualityIndex[vQuality] < 0) {
                        qualityIndex[vQuality] = 0;
                    }
                    currentVerseIndex = nextQualityEntries.length > 0
                        ? (qualityIndex[vQuality] % nextQualityEntries.length)
                        : 0;
                    console.log('✨ Quality rotated to: ' + vQuality);
                }
            }

            player.ammo = (player.ammo || 0) + Constants.AMMO_REWARD;
            network.sendQuizCorrect(undefined, "cloze");

            answerFullVerse = currentQuiz.verseText || (verseEntry ? verseEntry.Text : '');
            if (finalFocusTest) {
                const onPassed = finalFocusTest.onPassed;
                missionFinalFocusTest = null;
                answerResultTimeout = setTimeout(function() {
                    answerResultTimeout = null;
                    isAnswerCorrect = null;
                    answerFullVerse = null;
                    answerFullReference = null;
                    answerCorrectReference = null;
                    if (onPassed) onPassed();
                }, 1400);
            } else {
                setAnswerResultTimeout(9000);
            }

            if (typeof window.MusicManager !== 'undefined' && window.MusicManager.recordVerseLearned) {
                window.MusicManager.recordVerseLearned(currentReference, true);
            }

            if (typeof window.onQuizCorrectAnswer === 'function') {
                window.onQuizCorrectAnswer('cloze', currentReference);
            }
        } else {
            isAnswerCorrect = false;
            qualityIndex[vQuality] = (qualityIndex[vQuality] + 1) % currentQualityEntries.length;
            answerFullVerse = currentQuiz.verseText || (verseEntry ? verseEntry.Text : '');
            if (finalFocusTest) {
                answerResultTimeout = setTimeout(function() {
                    answerResultTimeout = null;
                    isAnswerCorrect = null;
                    answerFullVerse = null;
                    answerFullReference = null;
                    answerCorrectReference = null;
                    retryMissionFinalFocusTest();
                }, 3200);
            } else {
                setAnswerResultTimeout(12000);
            }

            if (!incorrectAnswerReferences.includes(currentReference)) {
                incorrectAnswerReferences.push(currentReference);
            }

            if (typeof window.onQuizWrongAnswer === 'function') {
                window.onQuizWrongAnswer('cloze', currentReference);
            }
        }
    }

    // --- Quiz Generation Entry Point ---
    function generateQuizForVerse(verse) {
        if (verse && verse.discipleshipQuestion) {
            return generateDiscipleshipQuiz(verse);
        }

        const mode = selectMode(verse);
        const capabilities = getCurrentLanguageCapabilities();
        const allowedModes = getAllowedQuizModes();
        const modePriority = [mode].concat(allowedModes
            .filter(function(candidate) { return candidate !== mode; }));
        let quiz = null;

        for (let i = 0; i < modePriority.length; i++) {
            const candidateMode = modePriority[i];
            if (!isModeSupportedForVerse(candidateMode, verse, capabilities)) {
                continue;
            }
            quiz = buildQuizForMode(candidateMode, verse);
            if (quiz) {
                break;
            }
        }

        if (quiz && verse) {
            if (!quiz.verseReference) quiz.verseReference = verse.Reference || verse.EnglishRef || '';
            if (!quiz.contentCategory) quiz.contentCategory = verse.Category || vQuality;
            quiz.verseWordCount = typeof verse.Text === 'string' ? verse.Text.trim().split(/\s+/).length : 0;
            if (missionQuizRuntime.currentFightNumber) {
                quiz.missionFightNumber = missionQuizRuntime.currentFightNumber;
                quiz.isMissionFocusVerse = missionQuizRuntime.usedFocusVerse === true;
            }
        }

        // Belt of Truth: auto-remove one wrong answer if belt available (not for cloze)
        if (quiz && quiz.mode !== 'cloze' && quiz.mode !== 'need_comparison' && typeof inventory !== 'undefined' && inventory.belt > 0 && quiz.options && quiz.options.length >= 3) {
            const wrongOptions = quiz.options.filter(opt => !opt.isCorrect);
            if (wrongOptions.length > 0) {
                const removeIdx = quiz.options.indexOf(wrongOptions[Math.floor(Math.random() * wrongOptions.length)]);
                quiz.options.splice(removeIdx, 1);
                inventory.belt--;
                if (typeof network !== 'undefined' && network.sendConsumeItem) {
                    network.sendConsumeItem('belt');
                }
                console.log('Belt of Truth: removed 1 distractor. Belt remaining:', inventory.belt);
            }
        }

        return quiz;
    }

    // --- Verse Focus (one demon, one verse, three staged questions) ---

    function isVerseFocusQuiz() {
        return !!(typeof window !== 'undefined' && window.VerseFocusMode &&
            window.VerseFocusMode.isActive() && currentQuiz && currentQuiz.verseFocusQuiz);
    }

    function handleVerseFocusAnswer(correct, reference, category) {
        const focusVerse = (window.VerseFocusMode && typeof window.VerseFocusMode.getCurrentVerse === 'function')
            ? window.VerseFocusMode.getCurrentVerse()
            : null;
        isAnswerCorrect = correct;
        answerFullVerse = focusVerse ? focusVerse.Text
            : (currentQuiz ? (currentQuiz.verseText || currentQuiz.promptText || '') : '');
        answerFullReference = reference || (currentQuiz ? currentQuiz.verseReference : null) || null;
        answerCorrectReference = null;

        if (correct) {
            if (typeof player !== 'undefined' && player) {
                // Verse Focus throws more demons at the player, so each correct
                // answer buys enough ammo to actually clear some space.
                player.ammo = (player.ammo || 0) + Constants.AMMO_REWARD * 2;
            }
            if (typeof network !== 'undefined' && network && network.sendQuizCorrect) {
                network.sendQuizCorrect(category, currentQuiz ? currentQuiz.mode : 'cloze');
            }
            if (typeof window.MusicManager !== 'undefined' && window.MusicManager.recordVerseLearned) {
                window.MusicManager.recordVerseLearned(reference, true);
            }
            if (typeof window.onQuizCorrectAnswer === 'function') {
                window.onQuizCorrectAnswer(currentQuiz ? currentQuiz.mode : 'cloze', reference, category);
            }
            setAnswerResultTimeout(6000);
        } else {
            if (typeof window.onQuizWrongAnswer === 'function') {
                window.onQuizWrongAnswer(currentQuiz ? currentQuiz.mode : 'cloze', reference);
            }
            setAnswerResultTimeout(9000);
        }

        if (window.VerseFocusMode && typeof window.VerseFocusMode.onAnswered === 'function') {
            window.VerseFocusMode.onAnswered(correct, reference);
        }
    }

    /**
     * Show a specific question about one pinned verse. Used by VerseFocusMode
     * so the same verse survives across the three difficulty stages.
     */
    function showVerseFocusQuiz(verse, stage) {
        if (!verse) return false;

        const category = verse.Category || vQuality;
        if (typeof organizedVerses !== 'undefined' && organizedVerses && organizedVerses[category]) {
            vQuality = category;
            if (typeof window !== 'undefined') window.vQuality = category;
            const index = organizedVerses[category].indexOf(verse);
            if (index >= 0) currentVerseIndex = index;
        }

        const words = typeof verse.Text === 'string'
            ? verse.Text.trim().split(/\s+/).filter(Boolean)
            : [];
        const wordCount = words.length || 1;

        let quiz = null;
        if (Number(stage) === 1) {
            quiz = generateMissingWordQuiz(verse);
            if (!quiz) quiz = generateFirstLetterQuiz(verse);
        } else {
            const hiddenWords = Number(stage) === 2
                ? Math.min(3, Math.max(1, wordCount - 1))
                : Math.min(6, Math.max(2, Math.ceil(wordCount / 2)));
            quiz = generateClozeQuiz(verse, { hiddenWords: hiddenWords, contentWords: true });
            if (!quiz) quiz = generateMissingWordQuiz(verse);
            if (!quiz) quiz = generateFirstLetterQuiz(verse);
        }

        if (!quiz) return false;

        quiz.verseReference = quiz.verseReference || verse.Reference || verse.EnglishRef || '';
        quiz.contentCategory = category;
        quiz.verseText = verse.Text;
        quiz.verseWordCount = wordCount;
        quiz.verseFocusQuiz = true;
        quiz.verseFocusStage = Number(stage) || 1;

        currentQuiz = quiz;
        isAnswerCorrect = null;
        answerFullVerse = null;
        answerFullReference = null;
        answerCorrectReference = null;
        clearAnswerResultTimeout();
        return true;
    }

    // --- Public verse/quiz flow ---

    function handleQuizAnswer(selectedOption) {
        if (!currentQuiz) return;
        
        // Cloze quizzes have their own handler
        if (currentQuiz.mode === 'cloze') return;

        // The bank reveal is already showing; ignore extra taps on the old buttons.
        if (currentQuiz.showBankReveal) return;

        // Need-comparison items are not tied to a verse in organizedVerses, so
        // they score without the quality-index bookkeeping below.
        if (currentQuiz.mode === 'need_comparison') {
            const correct = !!selectedOption.isCorrect;
            isAnswerCorrect = correct;
            answerFullVerse = selectedOption.text || '';
            answerFullReference = selectedOption.reference || selectedOption.display || '';
            answerCorrectReference = null;
            if (!correct && Array.isArray(currentQuiz.options)) {
                const correctOption = currentQuiz.options.find(function (option) {
                    return option && option.isCorrect;
                });
                if (correctOption) {
                    answerCorrectReference = correctOption.reference || correctOption.display || '';
                }
            }
            if (correct) {
                player.ammo = (player.ammo || 0) + Constants.AMMO_REWARD;
                if (typeof network !== 'undefined' && network.sendQuizCorrect) {
                    network.sendQuizCorrect(undefined, 'need_comparison');
                }
                if (typeof window.onQuizCorrectAnswer === 'function') {
                    window.onQuizCorrectAnswer('need_comparison', currentQuiz.verseReference);
                }
                setAnswerResultTimeout(9000);
            } else {
                if (typeof window.onQuizWrongAnswer === 'function') {
                    window.onQuizWrongAnswer('need_comparison', currentQuiz.verseReference);
                }
                setAnswerResultTimeout(12000);
            }
            return;
        }

        const isCorrect = selectedOption.isCorrect;
        if (isVerseFocusQuiz()) {
            handleVerseFocusAnswer(isCorrect, currentQuiz.verseReference || '', currentQuiz.contentCategory || vQuality);
            return;
        }
        if (currentQuiz.bankQuestion) {
            currentQuiz.showBankReveal = true;
            currentQuiz.userWasCorrect = isCorrect;
        }
        const activeQuality = (currentQuiz.contentCategory && organizedVerses && organizedVerses[currentQuiz.contentCategory])
            ? currentQuiz.contentCategory
            : vQuality;
        if (!organizedVerses || !organizedVerses[activeQuality] || organizedVerses[activeQuality].length === 0) {
            return;
        }
        if (typeof qualityIndex === 'undefined' || !qualityIndex) {
            qualityIndex = {};
        }
        if (typeof qualityTotal === 'undefined' || !qualityTotal) {
            qualityTotal = {};
        }
        if (typeof qualityIndex[activeQuality] !== 'number' || qualityIndex[activeQuality] < 0) {
            qualityIndex[activeQuality] = 0;
        }
        if (typeof qualityTotal[activeQuality] !== 'number' || qualityTotal[activeQuality] < 0) {
            qualityTotal[activeQuality] = 0;
        }

        vQuality = activeQuality;
        if (typeof window !== 'undefined') {
            window.vQuality = activeQuality;
        }

        const currentQualityEntries = organizedVerses[activeQuality];
        const verseEntry = currentQualityEntries[currentVerseIndex];
        const currentReference = currentQuiz.verseReference || (verseEntry ? verseEntry.Reference : '');
        const currentCategory = currentQuiz.contentCategory || (verseEntry ? (verseEntry.Category || activeQuality) : activeQuality);

        if (isCorrect) {
            isAnswerCorrect = true;
            qualityIndex[activeQuality] = (qualityIndex[activeQuality] + 1) % currentQualityEntries.length;
            qualityTotal[activeQuality] = qualityTotal[activeQuality] + 1;
            console.log(activeQuality + " total correct is: " + qualityTotal[activeQuality]);

            // Auto-rotate quality every 3 correct answers (restricted to this level's categories)
            if (qualityTotal[activeQuality] % 3 === 0) {
                const nextQuality = pickRandomLevelQuality(activeQuality);
                if (nextQuality) {
                    setActiveQuality(nextQuality);
                    const nextQualityEntries = organizedVerses[vQuality] || [];
                    if (typeof qualityIndex[vQuality] !== 'number' || qualityIndex[vQuality] < 0) {
                        qualityIndex[vQuality] = 0;
                    }
                    currentVerseIndex = nextQualityEntries.length > 0
                        ? (qualityIndex[vQuality] % nextQualityEntries.length)
                        : 0;
                    console.log('✨ Quality rotated to: ' + vQuality);
                }
            }

            player.ammo = (player.ammo || 0) + Constants.AMMO_REWARD;
            network.sendQuizCorrect(currentCategory, currentQuiz ? currentQuiz.mode : "cloze");

            const correctVerse = organizedVerses[vQuality] && organizedVerses[vQuality][currentVerseIndex];
            answerFullVerse = currentQuiz.answerRevealText || (correctVerse ? correctVerse.Text : '');
            setAnswerResultTimeout(currentQuiz.bankQuestion ? 18000 : 9000);

            // Track verse learning via music (if available)
            if (typeof window.MusicManager !== 'undefined' && window.MusicManager.recordVerseLearned) {
                window.MusicManager.recordVerseLearned(currentReference, true);
            }

            // Notify game.js of correct answer (for daily challenge & verse tracking)
            if (typeof window.onQuizCorrectAnswer === 'function') {
                window.onQuizCorrectAnswer(currentQuiz.mode, currentReference, currentCategory);
            }
        } else {
            isAnswerCorrect = false;
            qualityIndex[activeQuality] = (qualityIndex[activeQuality] + 1) % currentQualityEntries.length;
            const wrongVerse = currentQualityEntries[currentVerseIndex];
            answerFullVerse = currentQuiz.answerRevealText || (wrongVerse ? wrongVerse.Text : '');
            setAnswerResultTimeout(currentQuiz.bankQuestion ? 18000 : 9000);

            if (!incorrectAnswerReferences.includes(currentReference)) {
                incorrectAnswerReferences.push(currentReference);
            }

            if (typeof window.onQuizWrongAnswer === 'function') {
                window.onQuizWrongAnswer(currentQuiz.mode, currentReference);
            }
        }
    }

    function normalizeVerseReference(reference) {
        return String(reference || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    }

    function findMissionFocusVerse(config) {
        if (!config || !config.focusVerseReference || !organizedVerses) return null;
        const target = normalizeVerseReference(config.focusVerseReference);
        const categories = Object.keys(organizedVerses);
        for (let categoryIndex = 0; categoryIndex < categories.length; categoryIndex++) {
            const category = categories[categoryIndex];
            const categoryVerses = organizedVerses[category] || [];
            for (let verseIndex = 0; verseIndex < categoryVerses.length; verseIndex++) {
                const verse = categoryVerses[verseIndex];
                if (normalizeVerseReference(verse.Reference) === target ||
                    normalizeVerseReference(verse.EnglishRef) === target) {
                    return { category: category, index: verseIndex, verse: verse };
                }
            }
        }
        return null;
    }

    function selectMissionFocusVerse(config) {
        const percent = Number(config && config.focusVerseTestPercent);
        if (!config || !Number.isFinite(percent) || percent <= 0 || Math.random() * 100 >= percent) {
            return null;
        }
        const focus = findMissionFocusVerse(config);
        if (!focus) return null;
        vQuality = focus.category;
        if (typeof window !== 'undefined') window.vQuality = focus.category;
        currentVerseIndex = focus.index;
        missionQuizRuntime.usedFocusVerse = true;
        return focus.verse;
    }

    function startMissionFinalFocusTest(options, onPassed) {
        options = options || {};
        const config = getMissionCombatQuizConfig();
        const focus = findMissionFocusVerse({
            focusVerseReference: options.verseReference || (config && config.focusVerseReference)
        });
        if (!focus) return false;

        syncMissionQuizRuntime();
        clearAnswerResultTimeout();
        const wordCount = typeof focus.verse.Text === 'string'
            ? focus.verse.Text.trim().split(/\s+/).length
            : 1;
        const hiddenWords = options.hideAllWords
            ? wordCount
            : Math.min(wordCount, Math.max(2, missionQuizRuntime.fightNumber + 2));
        missionFinalFocusTest = {
            options: Object.assign({}, options),
            onPassed: typeof onPassed === 'function' ? onPassed : null
        };
        vQuality = focus.category;
        if (typeof window !== 'undefined') window.vQuality = focus.category;
        currentVerseIndex = focus.index;
        missionQuizRuntime.usedFocusVerse = true;
        currentQuiz = generateClozeQuiz(focus.verse, { hiddenWords: hiddenWords });
        if (!currentQuiz) {
            missionFinalFocusTest = null;
            return false;
        }
        currentQuiz.verseReference = focus.verse.Reference || focus.verse.EnglishRef || '';
        currentQuiz.contentCategory = focus.verse.Category || focus.category;
        currentQuiz.verseWordCount = wordCount;
        currentQuiz.missionFightNumber = missionQuizRuntime.currentFightNumber;
        currentQuiz.isMissionFocusVerse = true;
        currentQuiz.isMissionFinalFocusTest = true;
        currentQuiz.missionTaskId = options.stepId || missionQuizRuntime.taskId;
        isAnswerCorrect = null;
        answerFullVerse = null;
        answerFullReference = null;
        answerCorrectReference = null;
        return true;
    }

    function retryMissionFinalFocusTest() {
        if (!missionFinalFocusTest) return;
        const pending = missionFinalFocusTest;
        startMissionFinalFocusTest(pending.options, pending.onPassed);
    }

    function pickRandomVerse() {
        if (typeof window !== 'undefined' && window.VerseFocusMode && window.VerseFocusMode.isActive()) return false;
        if (missionFinalFocusTest) return false;
        syncActiveQuality();
        const combatQuiz = beginMissionQuizFight();
        const focusVerse = selectMissionFocusVerse(combatQuiz);
        if (focusVerse) {
            currentQuiz = generateQuizForVerse(focusVerse);
            clearAnswerResultTimeout();
            return true;
        }
        if (!organizedVerses || !organizedVerses[vQuality] || organizedVerses[vQuality].length === 0) {
            return false;
        }
        currentVerseIndex = Math.floor(Math.random() * organizedVerses[vQuality].length);
        const verse = organizedVerses[vQuality][currentVerseIndex];
        currentQuiz = generateQuizForVerse(verse);
        clearAnswerResultTimeout();
        return true;
    }

    // Per-category shuffle bags make random order useful for learning: a verse
    // is not repeated until every verse in its category has been offered once.
    const shuffledVerseOrders = {};

    function shuffleIndexes(length, lastIndex) {
        const indexes = [];
        for (let i = 0; i < length; i++) indexes.push(i);
        for (let i = indexes.length - 1; i > 0; i--) {
            const swapIndex = Math.floor(Math.random() * (i + 1));
            const temp = indexes[i];
            indexes[i] = indexes[swapIndex];
            indexes[swapIndex] = temp;
        }
        if (indexes.length > 1 && indexes[0] === lastIndex) {
            const temp = indexes[0];
            indexes[0] = indexes[1];
            indexes[1] = temp;
        }
        return indexes;
    }

    function pickShuffledVerseIndex(category, length) {
        let state = shuffledVerseOrders[category];
        if (!state || state.length !== length || state.position >= state.order.length) {
            state = {
                length,
                lastIndex: state ? state.lastIndex : null,
                order: shuffleIndexes(length, state ? state.lastIndex : null),
                position: 0
            };
            shuffledVerseOrders[category] = state;
        }
        const index = state.order[state.position++];
        state.lastIndex = index;
        return index;
    }

    function resetShuffledVerseOrder(category) {
        if (category) {
            delete shuffledVerseOrders[category];
        } else {
            Object.keys(shuffledVerseOrders).forEach(function(key) {
                delete shuffledVerseOrders[key];
            });
        }
    }

    function pickQualityVerse() {
        // Verse Focus drives its own pinned verse; the normal rotation and
        // timer must never replace it.
        if (typeof window !== 'undefined' && window.VerseFocusMode && window.VerseFocusMode.isActive()) return false;
        // Mandatory final focus tests are exclusive. The global verse timer,
        // category changes, and gameplay events must not replace them mid-answer.
        if (missionFinalFocusTest) return false;
        // Don't rotate verse while verse test is active
        if (typeof VerseTestScreen !== 'undefined' && VerseTestScreen.isActive()) return false;

        // Respect the category currently selected in the UI (window.vQuality)
        syncActiveQuality();

        const combatQuiz = beginMissionQuizFight();
        const focusVerse = selectMissionFocusVerse(combatQuiz);
        if (focusVerse) {
            console.log('Mission focus verse: ' + focusVerse.Reference +
                ' (fight ' + missionQuizRuntime.currentFightNumber + ')');
            currentQuiz = generateQuizForVerse(focusVerse);
            clearAnswerResultTimeout();
            return true;
        }

        if (!organizedVerses || !organizedVerses[vQuality] || organizedVerses[vQuality].length === 0) {
            return false;
        }
        if (typeof qualityIndex === 'undefined' || !qualityIndex) {
            qualityIndex = {};
        }
        if (typeof qualityIndex[vQuality] !== 'number' || qualityIndex[vQuality] < 0) {
            qualityIndex[vQuality] = 0;
        }
        qualityIndex[vQuality] = qualityIndex[vQuality] % organizedVerses[vQuality].length;

        const randomizeVerseOrder = typeof window !== 'undefined' && window.randomizeVerseOrder === true;
        currentVerseIndex = randomizeVerseOrder
            ? pickShuffledVerseIndex(vQuality, organizedVerses[vQuality].length)
            : qualityIndex[vQuality];
        console.log("Learn:" + vQuality + ", Index: " + currentVerseIndex + " out of " + organizedVerses[vQuality].length + (randomizeVerseOrder ? ' (shuffled)' : ''));
        const verse = organizedVerses[vQuality][currentVerseIndex];
        currentQuiz = generateQuizForVerse(verse);
        clearAnswerResultTimeout();

        // Try to play verse-specific learning music (non-blocking)
        if (!verse.discipleshipContent && typeof window.MusicManager !== 'undefined' && window.MusicManager.playVerseTrack) {
            window.MusicManager.playVerseTrack(verse.Reference).then(wasPlayed => {
                if (wasPlayed) {
                    console.log('🎵 Playing educational music for: ' + verse.Reference);
                }
            }).catch(err => {
                console.warn('Could not play verse music:', err);
            });
        }
        return true;
    }

    function setAnswerResultTimeout(duration) {
        if (answerResultTimeout) {
            clearTimeout(answerResultTimeout);
            answerResultTimeout = null;
        }

        answerResultTimeout = setTimeout(() => {
            clearAnswerResultTimeout();
            if (typeof window !== 'undefined' && window.VerseFocusMode && window.VerseFocusMode.isActive()) {
                window.VerseFocusMode.afterReveal();
            } else {
                pickQualityVerse();
            }
        }, duration);
    }

    function clearAnswerResultTimeout() {
        if (answerResultTimeout) {
            clearTimeout(answerResultTimeout);
            answerResultTimeout = null;
            isAnswerCorrect = null;
            answerFullVerse = null;
            answerFullReference = null;
            answerCorrectReference = null;
            lastAnsweredReference = null;
        }
    }

    // Public interface
    window.QuizManager = {
        organizeByCategory2,
        pickQualityVerse,
        pickRandomVerse,
        showVerseFocusQuiz,
        startMissionFinalFocusTest,
        isMissionFinalFocusTestActive: function() { return !!missionFinalFocusTest; },
        resetShuffledVerseOrder,
        handleQuizAnswer,
        handleClozeLetterSelect,
        getClozeDisplayText,
        // Exposed for the quiz regression scripts; not used by gameplay.
        __debug: {
            repairBlankPunctuation: repairBlankPunctuation,
            autoGenerateContentCloze: autoGenerateContentCloze,
            generateMissingWordQuiz: generateMissingWordQuiz,
            stripOptionEdges: stripOptionEdges
        },
        getMissionQuizDebug: function() {
            return Object.assign({}, missionQuizRuntime, {
                config: getMissionCombatQuizConfig(),
                currentMode: currentQuiz ? currentQuiz.mode : null,
                currentReference: currentQuiz ? currentQuiz.verseReference : null,
                progressiveHiddenWordCount: currentQuiz ? currentQuiz.progressiveHiddenWordCount : null,
                verseWordCount: currentQuiz ? currentQuiz.verseWordCount : null,
                isFinalFocusTest: !!(currentQuiz && currentQuiz.isMissionFinalFocusTest),
                missionTaskId: currentQuiz ? currentQuiz.missionTaskId || missionQuizRuntime.taskId : missionQuizRuntime.taskId,
                currentWordIndex: currentQuiz && currentQuiz.mode === 'cloze' ? currentQuiz.currentWordIndex : null,
                answerCount: currentQuiz && Array.isArray(currentQuiz.answers) ? currentQuiz.answers.length : null
            });
        }
    };
})();
