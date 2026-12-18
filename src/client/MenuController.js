/**
 * MenuController - Main menu tile grid with an enlarged preview step.
 *
 * The 4x4 grid shows compact icons. Tapping one opens a preview card with the
 * icon enlarged, a short description and a single Play/Open button, so the
 * player can decide before committing. Six reserved sockets keep room for the
 * next modes without changing the layout again.
 *
 * IIFE pattern; exposes window.MenuController and window.startMenuAction.
 */
(function () {
    const ITEMS = {
        verseFocus: {
            kicker: 'ONE VERSE AT A TIME',
            title: 'Verse Focus',
            desc: 'One demon, one verse. Read it first, then answer three questions that get harder as you go.',
            meta: 'About 3 minutes · 3 verses per session',
            art: 'images/menu/verse_focus_icon.png?v=3.0',
            action: 'verseFocus',
            badge: 'NEW'
        },
        freePlay: {
            kicker: 'CLASSIC',
            title: 'Free Play',
            desc: 'The fast arcade-style verse battle. Quizzes keep rotating through verses while you fight.',
            meta: 'The original experience, unchanged',
            art: 'images/menu/solo_game_icon.png?v=1.0',
            action: 'freePlay'
        },
        learn: {
            kicker: 'STUDY',
            title: 'Learn Verses',
            desc: 'Read and review verses at your own pace, with reference, category and study tools.',
            meta: 'No timer, no pressure',
            art: 'images/menu/learn_verses_icon.png?v=1.0',
            action: 'learn',
            cta: 'open'
        },
        missions: {
            kicker: 'CAMPAIGN',
            title: 'Missions',
            desc: 'Story missions with objectives, bosses and a verse to carry into battle.',
            meta: 'Chapter map and progress',
            art: 'images/menu/missions_icon.png?v=1.0',
            action: 'missions'
        },
        fun: {
            kicker: 'ARCADE',
            title: 'Fun Mode',
            desc: 'Combat-first arcade action where quizzes give bonuses instead of blocking you.',
            meta: 'Fast, forgiving and loud',
            art: 'images/menu/fun_mode_icon.png?v=1.0',
            action: 'fun'
        },
        custom: {
            kicker: 'SETUP',
            title: 'Custom Game',
            desc: 'Choose the map, difficulty, demons and quiz balance before you start.',
            meta: 'Build your own match',
            art: 'images/menu/custom_game_icon.png?v=1.0',
            action: 'custom'
        },
        multiplayer: {
            kicker: 'ONLINE',
            title: 'Multiplayer',
            desc: 'Join a room and fight alongside other players in real time.',
            meta: 'Needs an internet connection',
            art: 'images/menu/multiplayer_icon.png?v=1.0',
            action: 'multiplayer'
        },
        groups: {
            kicker: 'COMMUNITY',
            title: 'My Groups',
            desc: 'Play with your church, youth group or class and compare progress.',
            meta: 'Sign in to manage groups',
            art: 'images/menu/groups_icon.png?v=1.0',
            action: 'groups',
            cta: 'open'
        },
        help: {
            kicker: 'GUIDE',
            title: 'How to Play',
            desc: 'The basics, the controls and a few tips for your first fight.',
            meta: 'Short tutorial',
            art: 'images/menu/instructions_icon.png?v=1.0',
            action: 'help',
            cta: 'open'
        },
        options: {
            kicker: 'SETTINGS',
            title: 'Options',
            desc: 'Difficulty, speed, language, map style and quiz balance.',
            meta: 'Saved on this device',
            art: 'images/menu/options_icon.png?v=1.0',
            action: 'options',
            cta: 'open'
        }
    };

    let currentKey = null;
    let initialized = false;

    function tr(key, fallback) {
        if (typeof t !== 'function') return fallback;
        const value = t(key);
        return value === key ? fallback : value;
    }

    function localizedItem(key, item) {
        return {
            kicker: tr('menu.' + key + 'Kicker', item.kicker),
            title: tr('menu.' + key + 'Title', item.title),
            desc: tr('menu.' + key + 'Desc', item.desc),
            meta: tr('menu.' + key + 'Meta', item.meta)
        };
    }

    function getElements() {
        return {
            overlay: document.getElementById('menuPreview'),
            icon: document.getElementById('menuPreviewIcon'),
            kicker: document.getElementById('menuPreviewKicker'),
            title: document.getElementById('menuPreviewTitle'),
            desc: document.getElementById('menuPreviewDesc'),
            meta: document.getElementById('menuPreviewMeta'),
            badge: document.getElementById('menuPreviewBadge'),
            start: document.getElementById('menuPreviewStart'),
            back: document.getElementById('menuPreviewBack'),
            close: document.getElementById('menuPreviewClose'),
            grid: document.querySelector('#menuScreen .menu-grid')
        };
    }

    function open(key) {
        const item = ITEMS[key];
        if (!item) return false;
        const el = getElements();
        if (!el.overlay) return false;

        const copy = localizedItem(key, item);
        currentKey = key;

        if (el.icon) {
            el.icon.src = item.art;
            el.icon.alt = copy.title;
        }
        if (key === 'verseFocus' && window.VerseFocusMode &&
            typeof window.VerseFocusMode.getLearnedCount === 'function') {
            const learned = window.VerseFocusMode.getLearnedCount();
            if (learned > 0) {
                copy.meta = learned + (learned === 1 ? ' verse practiced' : ' verses practiced') +
                    ' on this device · ' + copy.meta;
            }
        }

        if (el.kicker) el.kicker.textContent = copy.kicker;
        if (el.title) el.title.textContent = copy.title;
        if (el.desc) el.desc.textContent = copy.desc;
        if (el.meta) el.meta.textContent = copy.meta;
        if (el.badge) el.badge.hidden = item.badge !== 'NEW';
        if (el.start) {
            el.start.textContent = item.cta === 'open'
                ? tr('menu.previewOpen', 'Open')
                : tr('menu.previewStart', 'Play');
        }

        el.overlay.classList.add('open');
        el.overlay.setAttribute('aria-hidden', 'false');

        // Focus the primary action so keyboard users can confirm immediately.
        if (el.start && typeof el.start.focus === 'function') {
            setTimeout(function () { el.start.focus(); }, 30);
        }

        if (window.Analytics && typeof Analytics.trackMenuClick === 'function') {
            Analytics.trackMenuClick('preview_' + key);
        }
        return true;
    }

    function close() {
        const el = getElements();
        currentKey = null;
        if (!el.overlay) return;
        el.overlay.classList.remove('open');
        el.overlay.setAttribute('aria-hidden', 'true');
    }

    function isOpen() {
        const el = getElements();
        return !!(el.overlay && el.overlay.classList.contains('open'));
    }

    function runAction(action) {
        switch (action) {
            case 'verseFocus':
                if (typeof window.startVerseFocus === 'function') {
                    window.startVerseFocus();
                } else {
                    console.error('Verse Focus is not available');
                }
                return;
            case 'freePlay':
                if (typeof startDefaultSoloExperience === 'function') {
                    startDefaultSoloExperience();
                } else {
                    startGame('solo');
                }
                return;
            case 'learn':
                window._enterReviewAfterInit = { returnTo: 'game' };
                startGame('solo');
                return;
            case 'missions': {
                const menuScreen = document.getElementById('menuScreen');
                if (menuScreen) menuScreen.style.display = 'none';
                showOverland();
                return;
            }
            case 'fun':
                startGame('fun');
                return;
            case 'custom':
                window.location.href = '/config';
                return;
            case 'multiplayer':
                if (!navigator.onLine) {
                    if (typeof showToast === 'function') {
                        showToast(tr('toasts.multiplayerRequiresInternet', 'Multiplayer needs an internet connection.'), 3000);
                    }
                    return;
                }
                window.location.href = '/lobby';
                return;
            case 'groups':
                if (typeof showGroupsPanel === 'function') showGroupsPanel();
                return;
            case 'help':
                if (typeof window.openTutorial === 'function') {
                    window.openTutorial();
                } else if (typeof showToast === 'function') {
                    showToast('The tutorial is unavailable right now.', 2500);
                }
                return;
            case 'options':
                if (typeof window.openMenuSettings === 'function') {
                    window.openMenuSettings();
                } else if (typeof showToast === 'function') {
                    showToast('Settings are unavailable right now.', 2500);
                }
                return;
            default:
                console.warn('Unknown menu action:', action);
        }
    }

    function confirmCurrent() {
        if (!currentKey) return false;
        const item = ITEMS[currentKey];
        const key = currentKey;
        close();
        if (window.Analytics && typeof Analytics.trackMenuClick === 'function') {
            Analytics.trackMenuClick(key + '_confirmed');
        }
        runAction(item.action);
        return true;
    }

    /** Start an item's action directly, skipping the preview (deeplinks/CTAs). */
    function start(key) {
        const item = ITEMS[key];
        if (!item) return false;
        close();
        runAction(item.action);
        return true;
    }

    function init() {
        if (initialized) return;
        initialized = true;

        const el = getElements();
        if (!el.grid || !el.overlay) {
            console.warn('MenuController: menu grid or preview overlay missing');
            return;
        }

        // Capture on the grid so existing per-button listeners never fire:
        // every tile goes through the enlarged preview first.
        el.grid.addEventListener('click', function (event) {
            const tile = event.target.closest ? event.target.closest('[data-menu-key]') : null;
            if (!tile) return;
            event.preventDefault();
            event.stopPropagation();
            const key = tile.getAttribute('data-menu-key');
            open(key);
        }, true);

        if (el.start) {
            el.start.addEventListener('click', function (event) {
                event.preventDefault();
                confirmCurrent();
            });
        }
        if (el.back) {
            el.back.addEventListener('click', function (event) {
                event.preventDefault();
                close();
            });
        }
        if (el.close) {
            el.close.addEventListener('click', function (event) {
                event.preventDefault();
                close();
            });
        }
        el.overlay.addEventListener('click', function (event) {
            if (event.target === el.overlay) close();
        });
        document.addEventListener('keydown', function (event) {
            if (event.key === 'Escape' && isOpen()) {
                event.preventDefault();
                close();
            }
        });
    }

    window.MenuController = {
        init: init,
        open: open,
        close: close,
        start: start,
        isOpen: isOpen,
        items: ITEMS
    };
    window.startMenuAction = start;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
