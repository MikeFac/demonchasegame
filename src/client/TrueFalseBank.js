// TrueFalseBank.js - Loads the comprehension-based True/False banks.
// English-only for now: banks are authored in English and keyed by category.
(function () {
    'use strict';

    const BASE_PATH = 'data/true-false/';
    const state = {
        ready: false,
        loading: false,
        failed: false,
        promise: null,
        index: null,
        banks: {},
        byKey: {},
        seen: {},
        last: {}
    };

    function slugify(value) {
        return String(value || '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
    }

    function categoryKeys(category) {
        const keys = [];
        const add = function (value) {
            const key = slugify(value);
            if (key && keys.indexOf(key) === -1) keys.push(key);
        };
        add(category);
        try {
            if (typeof I18n !== 'undefined' && typeof I18n.getCategoryKey === 'function') {
                add(I18n.getCategoryKey(category));
            }
        } catch (err) {
            // ignore i18n lookup failures
        }
        return keys;
    }

    function urlFor(relativePath) {
        try {
            return new URL(relativePath, document.baseURI).href;
        } catch (err) {
            return relativePath;
        }
    }

    function fetchJson(relativePath) {
        return fetch(urlFor(relativePath), { cache: 'no-cache' }).then(function (response) {
            if (!response.ok) throw new Error('HTTP ' + response.status + ' for ' + relativePath);
            return response.json();
        });
    }

    function indexBank(bank) {
        if (!bank || !Array.isArray(bank.questions) || bank.questions.length === 0) return;
        state.banks[bank.categoryKey] = bank;
        state.byKey[slugify(bank.categoryKey)] = bank;
        state.byKey[slugify(bank.category)] = bank;
    }

    function load() {
        if (state.promise) return state.promise;
        state.loading = true;
        state.promise = fetchJson(BASE_PATH + 'index.json')
            .then(function (index) {
                state.index = index;
                const categories = (index && Array.isArray(index.categories)) ? index.categories : [];
                return Promise.all(categories.map(function (entry) {
                    const file = entry && entry.file ? entry.file : (BASE_PATH + entry.categoryKey + '-en.json');
                    return fetchJson(file)
                        .then(indexBank)
                        .catch(function (err) {
                            console.warn('TrueFalseBank: could not load ' + file, err);
                        });
                }));
            })
            .then(function () {
                state.ready = true;
                state.loading = false;
                const count = Object.keys(state.banks).length;
                if (count > 0) {
                    console.log('TrueFalseBank: ready with ' + count + ' category banks');
                } else {
                    state.failed = true;
                    console.warn('TrueFalseBank: no banks loaded; falling back to generated True/False questions');
                }
                return count > 0;
            })
            .catch(function (err) {
                state.failed = true;
                state.loading = false;
                state.ready = false;
                console.warn('TrueFalseBank: load failed; falling back to generated True/False questions', err);
                return false;
            });
        return state.promise;
    }

    function getBank(category) {
        const keys = categoryKeys(category);
        for (let i = 0; i < keys.length; i++) {
            const bank = state.byKey[keys[i]];
            if (bank) return bank;
        }
        return null;
    }

    function pick(category) {
        const bank = getBank(category);
        if (!bank || !bank.questions || bank.questions.length === 0) return null;

        const bankKey = bank.categoryKey;
        let seen = state.seen[bankKey];
        if (!(seen instanceof Set)) {
            seen = new Set();
            state.seen[bankKey] = seen;
        }

        let pool = bank.questions.filter(function (q) { return !seen.has(q.id); });
        if (pool.length === 0) {
            seen.clear();
            pool = bank.questions.slice();
        }

        // Avoid showing the same question twice in a row when there is a choice.
        if (pool.length > 1 && state.last[bankKey]) {
            const withoutLast = pool.filter(function (q) { return q.id !== state.last[bankKey]; });
            if (withoutLast.length > 0) pool = withoutLast;
        }

        const question = pool[Math.floor(Math.random() * pool.length)];
        seen.add(question.id);
        state.last[bankKey] = question.id;
        return question;
    }

    function reset(category) {
        if (typeof category === 'undefined' || category === null) {
            state.seen = {};
            state.last = {};
            return;
        }
        const bank = getBank(category);
        if (bank) {
            delete state.seen[bank.categoryKey];
            delete state.last[bank.categoryKey];
        }
    }

    function isReady() {
        return state.ready && Object.keys(state.banks).length > 0;
    }

    function getStats() {
        const categories = Object.keys(state.banks).map(function (key) {
            return { categoryKey: key, category: state.banks[key].category, questions: state.banks[key].questions.length };
        });
        return {
            ready: state.ready,
            loading: state.loading,
            failed: state.failed,
            categoryCount: categories.length,
            questionCount: categories.reduce(function (sum, c) { return sum + c.questions; }, 0),
            categories: categories
        };
    }

    window.TrueFalseBank = {
        load: load,
        isReady: isReady,
        getBank: getBank,
        pick: pick,
        reset: reset,
        getStats: getStats
    };

    // Start loading immediately so the first True/False question can use it.
    load();
})();
