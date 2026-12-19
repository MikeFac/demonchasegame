/**
 * UILayout - Single source of truth for all UI element positions and dimensions.
 * Both Renderer.js (drawing) and InputHandler.js (click detection) reference this
 * to ensure coordinates always match.
 *
 * Depends on window.Constants being loaded first.
 */
const UILayout = (function () {
    const C = window.Constants || {};
    const BASE_CANVAS_WIDTH = 400;
    const QUALITY_LINE_HEIGHT = C.QUALITY_LINE_HEIGHT || 45;
    const HUD_ROW_HEIGHT = 24;
    const BUTTON_WIDTH = C.BUTTON_WIDTH || 84;
    const BUTTON_HEIGHT = C.BUTTON_HEIGHT || 21;
    const BUTTON_PADDING = C.BUTTON_PADDING || 4;
    const ANSWER_SECTION_HEIGHT = C.ANSWER_SECTION_HEIGHT || 17;

    function getScaleFactor(canvasWidth) {
        return canvasWidth / BASE_CANVAS_WIDTH;
    }

    function wrapTextWithContext(ctx, text, maxWidth) {
        const content = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
        if (!content) return [];
        const words = content.split(' ');
        const lines = [];
        let line = '';

        const appendWord = (word) => {
            if (!line) {
                if (ctx.measureText(word).width <= maxWidth) {
                    line = word;
                    return;
                }
                const pieces = [];
                let chunk = '';
                Array.from(word).forEach(function (ch) {
                    const candidate = chunk + ch;
                    if (chunk && ctx.measureText(candidate).width > maxWidth) {
                        pieces.push(chunk);
                        chunk = ch;
                    } else {
                        chunk = candidate;
                    }
                });
                if (chunk) pieces.push(chunk);
                pieces.forEach(function (piece, index) {
                    if (index === pieces.length - 1) line = piece;
                    else lines.push(piece);
                });
                return;
            }
            const candidate = line + ' ' + word;
            if (ctx.measureText(candidate).width <= maxWidth) {
                line = candidate;
                return;
            }
            lines.push(line);
            line = '';
            appendWord(word);
        };

        words.forEach(appendWord);
        if (line) lines.push(line);
        return lines;
    }

    function addEllipsisToWidth(ctx, line, maxWidth) {
        if (ctx.measureText(line + '…').width <= maxWidth) return line + '…';
        const chars = Array.from(line);
        while (chars.length > 1 && ctx.measureText(chars.join('') + '…').width > maxWidth) {
            chars.pop();
        }
        return chars.join('') + '…';
    }

    return {
        // Base constants (from Constants.js, re-exported for convenience)
        QUALITY_LINE_HEIGHT,
        HUD_ROW_HEIGHT,
        BUTTON_WIDTH,
        BUTTON_HEIGHT,
        BUTTON_PADDING,
        ANSWER_SECTION_HEIGHT,
        BASE_CANVAS_WIDTH,

        // Scale factor for responsive layouts
        getScaleFactor,

        // Playable area boundaries. Row 1 (category/speed/menu) is
        // QUALITY_LINE_HEIGHT tall; row 2 (HP/level/ammo/demons) is
        // HUD_ROW_HEIGHT tall. Everything below is playable.
        playableTop: QUALITY_LINE_HEIGHT + HUD_ROW_HEIGHT,

        // Hamburger menu button - aligned with top bar
        hamburgerButton: {
            width: 28,
            height: 24,
            rightOffset: 35,
            y: 5  // In line with the top bar
        },

        // Learn Verses button - center of top bar
        learnVersesButton: {
            width: 150,
            height: 20,
            y: 2
        },

        /**
         * Responsive Learn Verses rect. At 320-360 px the fixed 150 px button
         * would collide with the speed control, so it shrinks and shifts left.
         */
        getLearnVersesButton(canvasWidth) {
            const lb = this.learnVersesButton;
            const btnW = canvasWidth < 360 ? 112 : lb.width;
            const speedStart = this.getSpeedControlX(canvasWidth);
            const maxRight = speedStart - 6;
            let x = (canvasWidth - btnW) / 2;
            if (x + btnW > maxRight) x = maxRight - btnW;
            const minLeft = this.categoryIndicator.x + 68;
            if (x < minLeft) x = minLeft;
            return {
                x,
                y: lb.y,
                width: btnW,
                height: lb.height,
                compact: btnW < 140
            };
        },

        // Menu panel (when hamburger is open) - starts under the hamburger button, extends left
        menuPanel: {
            width: 160,
            rightOffset: 35,
            topOffset: 33,  // hamburger y (5) + height (24) + 4px gap = 33
            itemHeight: 32,
            padding: 8
        },

        // Category indicator (tappable text in top bar, replaces old quality buttons)
        categoryIndicator: {
            x: 7,
            y: 2,
            height: 20,
            maxWidth: 250  // max tap target width
        },

        // Category picker popup (full list of categories)
        categoryPicker: {
            width: 280,
            itemHeight: 32,
            padding: 10,
            columns: 2,
            itemSpacing: 6
        },

        // Quiz option buttons
        quizOptions: {
            width: 49,  // Base width for most quizzes
            height: 21,
            spacing: 7,
            startX: 14,  // Doubled from 7px for better mobile readability
            rightPadding: 7,  // Right-side padding constraint
            // Leave room for the home indicator and the quiz sheet's
            // bottom inset instead of drawing buttons against the edge.
            bottomOffset: 36
        },

        // Inventory button (floating "i" icon) - moved to LEFT side under top bars
        inventoryButton: {
            leftOffset: 20,  // Moved more to the right for better mobile click detection
            topOffset: QUALITY_LINE_HEIGHT + HUD_ROW_HEIGHT + 5,
            size: 28
        },

        // Verse Test button (floating "T" icon) - RIGHT side, positioned above quiz area
        verseTestButton: {
            rightOffset: 7,
            bottomOffset: 50,  // Increased from 30 to position fully in playable area
            size: 28
        },

        // Inventory panel (expandedHeight set dynamically by Renderer)
        inventoryPanel: {
            leftOffset: 20,  // Updated to match new inventoryButton position
            topOffset: QUALITY_LINE_HEIGHT + HUD_ROW_HEIGHT + 38,
            width: 170,
            height: 200,
            expandedHeight: 200
        },

        // Inventory "Use" button (offsets relative to panel top-left)
        inventoryUseButton: {
            xOffsetInPanel: 100,
            yOffsetInPanel: 30,
            width: 40,
            height: 22
        },

        // Game speed control (in top bar, left of hamburger)
        speedControl: {
            chevronWidth: 18,
            labelWidth: 28,
            height: 24,
            y: 5,
            gapBeforeHamburger: 7
        },

        getSpeedControlX(canvasWidth) {
            const totalWidth = this.speedControl.chevronWidth * 2 + this.speedControl.labelWidth;
            return canvasWidth - this.hamburgerButton.rightOffset - this.speedControl.gapBeforeHamburger - totalWidth;
        },

        getSpeedControlTotalWidth() {
            return this.speedControl.chevronWidth * 2 + this.speedControl.labelWidth;
        },

        // Helper methods for computed positions
        getHamburgerButtonX(canvasWidth) {
            return canvasWidth - this.hamburgerButton.rightOffset;
        },

        getMenuPanelX(canvasWidth) {
            // Right-align panel with hamburger button's right edge
            const hamburgerRight = canvasWidth - this.hamburgerButton.rightOffset + this.hamburgerButton.width;
            return hamburgerRight - this.menuPanel.width;
        },


        getCategoryPickerX(canvasWidth) {
            return (canvasWidth - this.categoryPicker.width) / 2;
        },

        getCategoryPickerY(canvasHeight) {
            return Math.max(30, (canvasHeight - 300) / 2);
        },

        getInventoryButtonX() {
            return this.inventoryButton.leftOffset;
        },

        getInventoryPanelX() {
            return this.inventoryPanel.leftOffset;
        },

        getVerseTestButtonX(canvasWidth) {
            return canvasWidth - this.verseTestButton.rightOffset - this.verseTestButton.size;
        },

        getVerseTestButtonY(canvasHeight) {
            return canvasHeight - this.verseTestButton.bottomOffset - this.verseTestButton.size;
        },

        getQuizButtonY(canvasHeight) {
            return canvasHeight - this.quizOptions.bottomOffset;
        },

        /**
         * Responsive layout shared by Renderer and InputHandler for the
         * standard quiz answer row. The question label sits above the answer
         * buttons, and the buttons share the full canvas width so they never
         * run off the right edge on narrow phones.
         */
        getQuizOptionLayout(ctx, quiz, canvasWidth, canvasHeight) {
            if (!ctx || !quiz || !Array.isArray(quiz.options) || quiz.options.length === 0) {
                return null;
            }
            const optionCount = quiz.options.length;
            const qo = this.quizOptions;
            const scale = getScaleFactor(canvasWidth);
            const compact = canvasWidth < 420;
            const sidePadding = Math.max(8, qo.startX * scale);
            const spacing = Math.max(4, qo.spacing * scale);
            const buttonHeight = qo.height;
            const buttonY = canvasHeight - qo.bottomOffset;

            ctx.save();

            // Question label above the button row, shrunk to fit at most two lines.
            const baseLabelSize = compact ? 14 : 16;
            const labelMaxWidth = Math.max(60, canvasWidth - sidePadding * 2);
            let labelFontSize = baseLabelSize;
            let labelLines = [];
            for (let size = baseLabelSize; size >= 10; size--) {
                ctx.font = `bold ${size}px Arial`;
                const wrapped = wrapTextWithContext(ctx, quiz.questionLabel || '', labelMaxWidth);
                labelFontSize = size;
                labelLines = wrapped;
                if (wrapped.length <= 2) break;
            }
            if (labelLines.length > 2) {
                labelLines = labelLines.slice(0, 2);
                ctx.font = `bold ${labelFontSize}px Arial`;
                labelLines[1] = addEllipsisToWidth(ctx, labelLines[1], labelMaxWidth);
            }
            const labelFont = `bold ${labelFontSize}px Arial`;
            const labelLineHeight = Math.max(12, Math.round(labelFontSize * 1.15));
            const labelBottom = buttonY - 4;
            const labelY = labelBottom - Math.max(0, labelLines.length - 1) * labelLineHeight;
            const labelTop = labelLines.length > 0 ? labelY - labelFontSize : labelBottom;

            // Equal-width option buttons across the available width.
            let buttonWidth = (canvasWidth - sidePadding * 2 - spacing * (optionCount - 1)) / optionCount;
            const maxButtonWidth = compact ? 110 : 120;
            if (optionCount <= 2 && buttonWidth > maxButtonWidth) {
                buttonWidth = maxButtonWidth;
            }
            buttonWidth = Math.max(28, buttonWidth);
            const totalButtonWidth = optionCount * buttonWidth + (optionCount - 1) * spacing;
            const startX = Math.max(sidePadding, (canvasWidth - totalButtonWidth) / 2);
            const maxOptionTextWidth = Math.max(18, buttonWidth - 8);
            const baseOptionFontSize = 12;
            const buttons = [];

            for (let i = 0; i < optionCount; i++) {
                const text = quiz.options[i] && quiz.options[i].text != null
                    ? String(quiz.options[i].text)
                    : '';
                let fontSize = baseOptionFontSize;
                let lineHeight = fontSize + 1;
                let lines = [];
                let fits = false;

                for (let size = baseOptionFontSize; size >= 8; size--) {
                    ctx.font = `${size}px Arial`;
                    const wrapped = wrapTextWithContext(ctx, text, maxOptionTextWidth);
                    const lh = size + 1;
                    fontSize = size;
                    lineHeight = lh;
                    lines = wrapped;
                    if (wrapped.length * lh <= buttonHeight - 2) {
                        fits = true;
                        break;
                    }
                }

                if (!fits) {
                    const lh = 9;
                    const maxLines = Math.max(1, Math.floor((buttonHeight - 2) / lh));
                    ctx.font = '8px Arial';
                    if (lines.length > maxLines) {
                        lines = lines.slice(0, maxLines);
                        lines[lines.length - 1] = addEllipsisToWidth(ctx, lines[lines.length - 1], maxOptionTextWidth);
                    }
                    fontSize = 8;
                    lineHeight = lh;
                }

                buttons.push({
                    x: startX + i * (buttonWidth + spacing),
                    y: buttonY,
                    width: buttonWidth,
                    height: buttonHeight,
                    fontSize: fontSize,
                    lineHeight: lineHeight,
                    lines: lines.length ? lines : ['']
                });
            }

            ctx.restore();

            return {
                compact: compact,
                buttonY: buttonY,
                buttonHeight: buttonHeight,
                buttonWidth: buttonWidth,
                spacing: spacing,
                sidePadding: sidePadding,
                labelFont: labelFont,
                labelFontSize: labelFontSize,
                labelLineHeight: labelLineHeight,
                labelLines: labelLines,
                labelX: sidePadding,
                labelY: labelY,
                labelTop: labelTop,
                labelBottom: labelBottom,
                buttons: buttons
            };
        },

        /**
         * Shared geometry for the opaque quiz sheet used by the 2D, 2.5D and
         * 3D renderers. Returns null for modes that draw their own panel
         * (the which-verse-fits strip), so callers can skip the sheet.
         *
         * The sheet is bottom-anchored, covers the full width and adapts its
         * height to the quiz type. `contentTop` is where quiz text may start;
         * the header (kicker + reference + cloze hint) lives above it.
         */
        getQuizSheetRect(quiz, canvasWidth, canvasHeight) {
            if (!quiz) return null;
            if (quiz.mode === 'need_comparison') return null;
            const W = canvasWidth;
            const H = canvasHeight;
            let height;
            if (quiz.bankQuestion) {
                height = Math.max(290, Math.min(390, Math.round(H * 0.42)));
            } else if (quiz.mode === 'cloze') {
                height = Math.max(220, Math.min(320, Math.round(H * 0.30)));
            } else {
                height = Math.max(250, Math.min(350, Math.round(H * 0.34)));
            }
            // Never eat more than the lower two-thirds of a short screen.
            if (H < 620) height = Math.min(height, Math.max(190, H - 300));
            const y = Math.max((this.playableTop || 66) + 84, H - height);
            const isCloze = quiz.mode === 'cloze';
            const headerHeight = isCloze ? 54 : 44;
            return {
                x: 0,
                y: y,
                width: W,
                height: H - y,
                radius: 16,
                headerHeight: headerHeight,
                contentTop: y + headerHeight + 8
            };
        },

        // Responsive quiz options based on canvas width
        getQuizOptions(canvasWidth) {
            const scale = getScaleFactor(canvasWidth);
            return {
                width: this.quizOptions.width * scale,
                height: this.quizOptions.height,
                spacing: this.quizOptions.spacing * scale,
                startX: Math.max(7, this.quizOptions.startX * scale),
                rightPadding: Math.max(5, this.quizOptions.rightPadding * scale),
                bottomOffset: this.quizOptions.bottomOffset
            };
        }
    };
})();

window.UILayout = UILayout;
