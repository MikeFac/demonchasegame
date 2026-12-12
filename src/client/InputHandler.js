/**
 * InputHandler - Manages all user input for the game
 * Handles mouse clicks and provides the current target position for player movement
 */
class InputHandler {
    constructor(canvas, constants) {
        this.canvas = canvas;
        this.constants = constants;
        this.viewMode = '2d';
        this.overlandTouchGesture = null;

        // Movement target in WORLD coordinates (where player should move towards)
        this.worldTargetX = null;
        this.worldTargetY = null;

        // Camera reference (set externally)
        this.camera = { x: 0, y: 0 };

        // Click processing callbacks
        this.callbacks = {
            onCategoryIndicatorClick: null,
            onCategorySelect: null,
            onCategoryPickerClose: null,
            onQuizOptionClick: null,
            onReviewButtonClick: null,
            onReviewModeClick: null,
            onOverlandClick: null, // (x, y) => void - Overland mode click handler
            onGameClick: null, // (x, y) => boolean (handled?)
            onHamburgerClick: null,
            onMenuItemClick: null, // (itemId) => void
            onMouseMove: null, // (x, y) => void
            onSpeedChange: null // (direction: -1 or 1) => void
        };

        // Bind event handlers
        this._handleClick = this._handleClick.bind(this);
        this._handleMouseMove = this._handleMouseMove.bind(this);
        this._handleTouchStart = this._handleTouchStart.bind(this);
        this._handleTouchMove = this._handleTouchMove.bind(this);
        this._handleTouchEnd = this._handleTouchEnd.bind(this);

        // Attach listeners
        canvas.addEventListener('click', this._handleClick);
        canvas.addEventListener('mousemove', this._handleMouseMove);
        canvas.addEventListener('touchstart', this._handleTouchStart, { passive: false });
        canvas.addEventListener('touchmove', this._handleTouchMove, { passive: false });
        canvas.addEventListener('touchend', this._handleTouchEnd, { passive: false });
    }

    /**
     * Set callbacks for various click actions
     * @param {Object} callbacks - Object containing callback functions
     */
    setCallbacks(callbacks) {
        Object.assign(this.callbacks, callbacks);
    }

    /**
     * Set the camera reference for coordinate conversion
     * @param {Object} camera - Camera object with x, y
     */
    setCamera(camera) {
        this.camera = camera;
    }

    /**
     * Get the current movement target in world coordinates
     * @returns {{x: number, y: number} | null}
     */
    getWorldTarget() {
        if (this.worldTargetX === null || this.worldTargetY === null) {
            return null;
        }
        return { x: this.worldTargetX, y: this.worldTargetY };
    }

    getMovementIntent() {
        return null;
    }

    /**
     * Clear the movement target (player has arrived)
     */
    clearTarget() {
        this.worldTargetX = null;
        this.worldTargetY = null;
    }

    /**
     * Internal click handler
     * @param {MouseEvent} event 
     */
    _handleClick(event) {
        const point = this._getCanvasPoint(event.clientX, event.clientY);
        const clickedX = point.x;
        const clickedY = point.y;

        // Dispatch to appropriate handler based on game mode
        // Note: gameMode is a global variable from game.js
        if (typeof gameMode !== 'undefined' && gameMode === 'review') {
            if (typeof ReviewMode !== 'undefined' && typeof ReviewMode.handleReviewClick === 'function') {
                ReviewMode.handleReviewClick(clickedX, clickedY);
            }
            return;
        }

        // Handle VOTD modes
        if (typeof gameMode !== 'undefined' && gameMode === 'votd') {
            if (typeof votdMode !== 'undefined' && votdMode === 'learning' && typeof VotdLearningMode !== 'undefined') {
                VotdLearningMode.handleClick(clickedX, clickedY);
            } else if (typeof votdMode !== 'undefined' && votdMode === 'test' && typeof VotdTestMode !== 'undefined') {
                VotdTestMode.handleClick(clickedX, clickedY);
            }
            return;
        }
        
        // Handle Overland (mission selection) mode
        if (typeof gameMode !== 'undefined' && gameMode === 'overland') {
            if (this.callbacks.onOverlandClick) {
                this.callbacks.onOverlandClick(clickedX, clickedY);
            }
            return;
        }

        // Game mode clicks
        this._handleGameModeClick(clickedX, clickedY);
    }
    
    /**
     * Internal mousemove handler
     * @param {MouseEvent} event
     */
    _handleMouseMove(event) {
        const point = this._getCanvasPoint(event.clientX, event.clientY);
        const mouseX = point.x;
        const mouseY = point.y;

        if (typeof gameMode !== 'undefined' && gameMode === 'review') {
            if (typeof ReviewMode !== 'undefined' && typeof ReviewMode.handleMouseMove === 'function') {
                ReviewMode.handleMouseMove(mouseX, mouseY);
            }
        }

        if (typeof gameMode !== 'undefined' && gameMode === 'votd') {
            if (typeof votdMode !== 'undefined' && votdMode === 'learning' && typeof VotdLearningMode !== 'undefined') {
                VotdLearningMode.handleMouseMove(mouseX, mouseY);
            }
        }

        if (this.callbacks.onMouseMove) {
            this.callbacks.onMouseMove(mouseX, mouseY);
        }
    }

    _handleTouchStart(event) {
        if (!event.changedTouches || event.changedTouches.length === 0) return;
        event.preventDefault();
        const touch = event.changedTouches[0];
        const point = this._getCanvasPoint(touch.clientX, touch.clientY);
        if (typeof gameMode !== 'undefined' && gameMode === 'overland') {
            this.overlandTouchGesture = { x: point.x, y: point.y, moved: false };
            return;
        }
        this._handleGameModeTouch(point.x, point.y, false);
    }

    _handleTouchMove(event) {
        if (!event.changedTouches || event.changedTouches.length === 0) return;
        event.preventDefault();
        const touch = event.changedTouches[0];
        const point = this._getCanvasPoint(touch.clientX, touch.clientY);
        if (typeof gameMode !== 'undefined' && gameMode === 'overland') {
            if (this.overlandTouchGesture) {
                const dx = point.x - this.overlandTouchGesture.x;
                const dy = point.y - this.overlandTouchGesture.y;
                if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
                    this.overlandTouchGesture.moved = true;
                }
            }
            return;
        }
        this._handleGameModeTouch(point.x, point.y, true);
    }

    _handleTouchEnd(event) {
        if (event) event.preventDefault();
        if (typeof gameMode !== 'undefined' && gameMode === 'overland') {
            if (this.overlandTouchGesture && !this.overlandTouchGesture.moved && this.callbacks.onOverlandClick) {
                this.callbacks.onOverlandClick(this.overlandTouchGesture.x, this.overlandTouchGesture.y);
            }
            this.overlandTouchGesture = null;
        }
    }

    _handleGameModeTouch(x, y, isDrag) {
        if (typeof gameMode !== 'undefined' && gameMode === 'review') {
            if (!isDrag && typeof ReviewMode !== 'undefined' && typeof ReviewMode.handleReviewClick === 'function') {
                ReviewMode.handleReviewClick(x, y);
            }
            return;
        }

        if (typeof gameMode !== 'undefined' && gameMode === 'votd') {
            if (!isDrag && typeof votdMode !== 'undefined' && votdMode === 'learning' && typeof VotdLearningMode !== 'undefined') {
                VotdLearningMode.handleClick(x, y);
            } else if (!isDrag && typeof votdMode !== 'undefined' && votdMode === 'test' && typeof VotdTestMode !== 'undefined') {
                VotdTestMode.handleClick(x, y);
            }
            return;
        }

        if (typeof gameMode !== 'undefined' && gameMode === 'overland') {
            if (!isDrag && this.callbacks.onOverlandClick) {
                this.callbacks.onOverlandClick(x, y);
            }
            return;
        }

        this._handleGameModeClick(x, y);
    }

    _getCanvasPoint(clientX, clientY) {
        if (window.Viewport && typeof Viewport.toLogicalPoint === 'function') {
            return Viewport.toLogicalPoint(clientX, clientY, this.canvas);
        }
        const rect = this.canvas.getBoundingClientRect();
        const scaleX = this.canvas.width / rect.width;
        const scaleY = this.canvas.height / rect.height;
        return {
            x: (clientX - rect.left) * scaleX,
            y: (clientY - rect.top) * scaleY
        };
    }

    /**
     * Handle clicks during game mode
     * @param {number} clickedX 
     * @param {number} clickedY 
     */
    _handleGameModeClick(clickedX, clickedY) {
        const { QUALITY_LINE_HEIGHT, BUTTON_HEIGHT, BUTTON_WIDTH, ANSWER_SECTION_HEIGHT } = this.constants;

        // Check if VerseTestScreen is active (highest priority overlay)
        if (typeof VerseTestScreen !== 'undefined' && VerseTestScreen.isActive()) {
            VerseTestScreen.handleClick(clickedX, clickedY, Viewport.width, Viewport.height);
            return;
        }

        if (typeof window !== 'undefined' &&
            typeof window.isStoryPaused === 'function' &&
            window.isStoryPaused()) {
            if (typeof window.handleStoryPauseClick === 'function') {
                window.handleStoryPauseClick(clickedX, clickedY);
            }
            return;
        }

        // Check if goals overlay is visible (dismiss on any click)
        if (typeof goalsOverlayVisible !== 'undefined' && goalsOverlayVisible) {
            goalsOverlayVisible = false;
            return;
        }

        const startHereSummary = (typeof window !== 'undefined' && window.startHereSummaryState)
            ? window.startHereSummaryState
            : null;
        if (startHereSummary && Array.isArray(startHereSummary.buttonRects) && startHereSummary.buttonRects.length) {
            for (const rect of startHereSummary.buttonRects) {
                if (clickedX >= rect.x && clickedX <= rect.x + rect.width &&
                    clickedY >= rect.y && clickedY <= rect.y + rect.height) {
                    if (typeof window.handleStartHereSummaryClick === 'function') {
                        window.handleStartHereSummaryClick(rect.id);
                    }
                    return;
                }
            }
            return;
        }

        // Check if game-over modal is visible (highest priority)
        if (this.gameOverModalVisible && this.restartButtonRect) {
            const { x: btnX, y: btnY, width: btnW, height: btnH } = this.restartButtonRect;

            if (clickedX >= btnX && clickedX <= btnX + btnW &&
                clickedY >= btnY && clickedY <= btnY + btnH) {
                // Delegate to callback so game.js can handle missions vs solo vs multiplayer
                console.log('[INPUT] Game over button clicked. Has callback?', !!this.callbacks.onGameOverButtonClick, 'Callbacks:', Object.keys(this.callbacks));
                if (this.callbacks.onGameOverButtonClick) {
                    console.log('[INPUT] Calling onGameOverButtonClick callback');
                    this.callbacks.onGameOverButtonClick();
                } else if (typeof isSoloGame !== 'undefined' && !isSoloGame) {
                    console.log("Returning to lobby...");
                    window.location.href = '/lobby';
                } else {
                    console.log("Restarting game...");
                    window.location.reload();
                }
                return;
            }
            // Click anywhere else on modal is consumed (no action behind modal)
            return;
        }

        // Check if speed prompt dialog is visible (dismiss on any click)
        if (typeof speedPromptVisible !== 'undefined' && speedPromptVisible) {
            speedPromptVisible = false;
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem('dcgame_speedPromptShown', 'true');
            }
            return;
        }

        // Check speed control chevron buttons (in top bar)
        if (typeof UILayout !== 'undefined') {
            const sc = UILayout.speedControl;
            const scX = UILayout.getSpeedControlX(Viewport.width);
            const scY = sc.y;
            const chevW = sc.chevronWidth;
            const labelW = sc.labelWidth;
            const scH = sc.height;

            if (clickedY >= scY && clickedY <= scY + scH) {
                if (clickedX >= scX && clickedX < scX + chevW) {
                    if (this.callbacks.onSpeedChange) this.callbacks.onSpeedChange(-1);
                    return;
                }
                if (clickedX >= scX + chevW + labelW && clickedX < scX + chevW + labelW + chevW) {
                    if (this.callbacks.onSpeedChange) this.callbacks.onSpeedChange(1);
                    return;
                }
            }
        }

        // Check hamburger menu button (top-right)
        const hb = UILayout.hamburgerButton;
        const hamburgerBtnX = UILayout.getHamburgerButtonX(Viewport.width);
        if (
            clickedX >= hamburgerBtnX &&
            clickedX <= hamburgerBtnX + hb.width &&
            clickedY >= hb.y &&
            clickedY <= hb.y + hb.height
        ) {
            if (this.callbacks.onHamburgerClick) {
                this.callbacks.onHamburgerClick();
            }
            return;
        }

        // Check Learn Verses button (center of top bar)
        const lb = UILayout.getLearnVersesButton(Viewport.width);
        if (
            clickedX >= lb.x &&
            clickedX <= lb.x + lb.width &&
            clickedY >= lb.y &&
            clickedY <= lb.y + lb.height
        ) {
            if (this.callbacks.onMenuItemClick) {
                this.callbacks.onMenuItemClick('review');
            }
            return;
        }

        // Check menu panel items (if menu is open)
        if (typeof menuOpen !== 'undefined' && menuOpen) {
            const mp = UILayout.menuPanel;
            const panelX = UILayout.getMenuPanelX(Viewport.width);
            const panelY = mp.topOffset;
            const itemH = mp.itemHeight;
            const padding = mp.padding;

            const menuItems = [
                'review',
                'playPause',
                'nextSong',
                'goals',
                'verseCotD',
                'verseTest',
                'toggleTestShield',
                'songs',
                'affinityHelp',
                'futureFeatures',
                'viewMode2d',
                'viewModeThirdPerson',
                'viewModeFirstPerson',
                'shareGame',
                'leave'
            ];

            for (let index = 0; index < menuItems.length; index++) {
                const itemY = panelY + padding + (itemH + padding / 2) * index;
                if (
                    clickedX >= panelX + padding &&
                    clickedX <= panelX + mp.width - padding &&
                    clickedY >= itemY &&
                    clickedY <= itemY + itemH
                ) {
                    if (this.callbacks.onMenuItemClick) {
                        this.callbacks.onMenuItemClick(menuItems[index]);
                    }
                    return;
                }
            }

            // Click outside menu items but inside panel - just close menu
            const itemCount = menuItems.length;
            const panelHeight = padding * 2 + itemCount * itemH + (itemCount - 1) * (padding / 2);
            if (
                clickedX >= panelX &&
                clickedX <= panelX + mp.width &&
                clickedY >= panelY &&
                clickedY <= panelY + panelHeight
            ) {
                if (this.callbacks.onHamburgerClick) {
                    this.callbacks.onHamburgerClick(); // Toggle off
                }
                return;
            }
        }
        // Check category picker (if open, it's a modal overlay — consume all clicks)
        if (typeof categoryPickerOpen !== 'undefined' && categoryPickerOpen) {
            const cp = UILayout.categoryPicker;
            const panelX = UILayout.getCategoryPickerX(Viewport.width);
            const panelY = UILayout.getCategoryPickerY(Viewport.height);
            const categories = (typeof QUALITIES !== 'undefined') ? QUALITIES : [];
            const cols = cp.columns;
            const rows = Math.ceil(categories.length / cols);
            const colWidth = (cp.width - cp.padding * 2 - cp.itemSpacing * (cols - 1)) / cols;
            const panelH = cp.padding + rows * (cp.itemHeight + cp.itemSpacing) + cp.padding + 30;

            // Check if click is inside a category item
            let clickedCategory = false;
            for (let idx = 0; idx < categories.length; idx++) {
                const col = idx % cols;
                const row = Math.floor(idx / cols);
                const itemX = panelX + cp.padding + col * (colWidth + cp.itemSpacing);
                const itemY = panelY + 30 + cp.padding + row * (cp.itemHeight + cp.itemSpacing);

                if (clickedX >= itemX && clickedX <= itemX + colWidth &&
                    clickedY >= itemY && clickedY <= itemY + cp.itemHeight) {
                    if (this.callbacks.onCategorySelect) {
                        this.callbacks.onCategorySelect(categories[idx]);
                    }
                    clickedCategory = true;
                    break;
                }
            }

            // Any click (inside or outside panel) closes the picker
            if (!clickedCategory && this.callbacks.onCategoryPickerClose) {
                this.callbacks.onCategoryPickerClose();
            }
            return;
        }

        // Check category indicator tap (top bar)
        {
            const ci = UILayout.categoryIndicator;
            if (clickedX >= ci.x && clickedX <= ci.x + ci.maxWidth &&
                clickedY >= ci.y && clickedY <= ci.y + ci.height) {
                if (this.callbacks.onCategoryIndicatorClick) {
                    this.callbacks.onCategoryIndicatorClick();
                }
                return;
            }
        }

        // Check cloze letter buttons FIRST (before movement target)
        if (typeof currentQuiz !== 'undefined' && currentQuiz && currentQuiz.mode === 'cloze' &&
            currentQuiz.letterOptions && !currentQuiz.isComplete && !currentQuiz.showFullAnswer) {

            const canvasWidth = Viewport.width;

            // Must match letter button layout in Renderer.displayClozeOptions
            const letterBtnHeight = 24;
            const letterBtnWidth = 44;
            const letterBtnSpacing = 5;
            const letterY = Viewport.height - letterBtnHeight - 6;

            const letterButtons = currentQuiz.letterOptions || [];
            const totalButtonsWidth = letterButtons.length * letterBtnWidth + (letterButtons.length - 1) * letterBtnSpacing;
            const letterStartX = (canvasWidth - totalButtonsWidth) / 2;

            for (let i = 0; i < letterButtons.length; i++) {
                const letter = letterButtons[i];
                const btnX = letterStartX + i * (letterBtnWidth + letterBtnSpacing);

                if (
                    clickedX >= btnX &&
                    clickedX <= btnX + letterBtnWidth &&
                    clickedY >= letterY &&
                    clickedY <= letterY + letterBtnHeight
                ) {
                    if (typeof dbg === 'function') dbg('CLICK', `cloze letter '${letter}' at (${clickedX.toFixed(0)},${clickedY.toFixed(0)}) btnY=${letterY}`);
                    if (typeof QuizManager !== 'undefined' && QuizManager.handleClozeLetterSelect) {
                        QuizManager.handleClozeLetterSelect(letter);
                    }
                    return;
                }
            }
        }

        // Check quiz option buttons before movement so bottom-row UI taps are not
        // interpreted as movement targets.
        if (typeof currentQuiz !== 'undefined' && currentQuiz && currentQuiz.options && !currentQuiz.showBankReveal && typeof ctx !== 'undefined') {
            if (currentQuiz.mode === 'need_comparison') {
                if (typeof window !== 'undefined' && window.NeedQuizMode) {
                    const res = window.NeedQuizMode.handleClick(clickedX, clickedY, currentQuiz);
                    if (res) {
                        if (res.action === 'answer' && this.callbacks.onQuizOptionClick) {
                            this.callbacks.onQuizOptionClick(currentQuiz.options[res.index], res.index);
                        }
                        return;
                    }
                }
                // Not a quiz hit: fall through so the click still moves the player.
            } else if (this._isDiscipleshipGridQuiz(currentQuiz)) {
                const buttons = this._getDiscipleshipQuizButtons(currentQuiz);
                for (let i = 0; i < buttons.length; i++) {
                    const button = buttons[i];
                    if (
                        clickedX >= button.x &&
                        clickedX <= button.x + button.width &&
                        clickedY >= button.y &&
                        clickedY <= button.y + button.height
                    ) {
                        if (this.callbacks.onQuizOptionClick) {
                            this.callbacks.onQuizOptionClick(currentQuiz.options[i], i);
                        }
                        return;
                    }
                }
            } else {
                const qo = UILayout.quizOptions;
                const optionStartX = qo.startX;
                const buttonHeight = qo.height;
                const buttonSpacing = qo.spacing;
                const buttonY = UILayout.getQuizButtonY(Viewport.height);

                const optionCount = currentQuiz.options.length;

                // Button sizing: true/false=70px, missing word=65px, others=49px (must match Renderer)
                let buttonWidth;
                if (optionCount === 2) {
                    buttonWidth = 70;  // True/false
                } else if (optionCount === 4) {
                    buttonWidth = 65;  // Missing word
                } else {
                    buttonWidth = qo.width;  // Default
                }

                ctx.font = 'bold 16px Arial'; // Must match Renderer.displayQuizOptions font for label
                const labelText = currentQuiz.questionLabel || '';
                const labelTextWidth = ctx.measureText(labelText).width;
                const maxLabelWidth = Viewport.width - optionStartX - (qo.rightPadding || 7) - (optionCount * buttonWidth + (optionCount - 1) * buttonSpacing) - 14;


                // Calculate label width (accounting for possible 2-line wrapping)
                let labelWidth = labelTextWidth;
                if (labelTextWidth > maxLabelWidth) {
                    // Label wraps to 2 lines, calculate actual width
                    const words = labelText.split(' ');
                    let line1 = '';
                    let currentLine = '';

                    for (let i = 0; i < words.length; i++) {
                        const testLine = currentLine ? currentLine + ' ' + words[i] : words[i];
                        const testWidth = ctx.measureText(testLine).width;

                        if (testWidth > maxLabelWidth && currentLine.length > 0) {
                            line1 = currentLine;
                            currentLine = words[i];
                        } else {
                            currentLine = testLine;
                        }
                    }

                    const line2 = currentLine;
                    labelWidth = Math.max(
                        ctx.measureText(line1).width,
                        ctx.measureText(line2).width
                    );
                }

                for (let i = 0; i < optionCount; i++) {
                    const buttonX = optionStartX + labelWidth + 14 + i * (buttonWidth + buttonSpacing);


                    if (
                        clickedX >= buttonX &&
                        clickedX <= buttonX + buttonWidth &&
                        clickedY >= buttonY &&
                        clickedY <= buttonY + buttonHeight
                    ) {
                        if (typeof dbg === 'function') dbg('CLICK', `quiz option '${currentQuiz.options[i]}' at (${clickedX.toFixed(0)},${clickedY.toFixed(0)}) btnY=${buttonY}`);
                        if (this.callbacks.onQuizOptionClick) {
                            this.callbacks.onQuizOptionClick(currentQuiz.options[i], i);
                        }
                        return;
                    }
                }
            }
        }

        this._handlePlayableAreaClick(clickedX, clickedY, QUALITY_LINE_HEIGHT, BUTTON_HEIGHT, ANSWER_SECTION_HEIGHT);

    }

    /**
     * Clean up event listeners
     */
    destroy() {
        this.canvas.removeEventListener('click', this._handleClick);
        this.canvas.removeEventListener('mousemove', this._handleMouseMove);
        this.canvas.removeEventListener('touchstart', this._handleTouchStart);
        this.canvas.removeEventListener('touchmove', this._handleTouchMove);
        this.canvas.removeEventListener('touchend', this._handleTouchEnd);
    }

    _isDiscipleshipGridQuiz(quiz) {
        return !!(quiz && quiz.discipleshipContent && Array.isArray(quiz.options) && quiz.options.length > 2);
    }

    _getDiscipleshipQuizButtons(quiz) {
        const optionCount = quiz.options.length;
        const columns = Math.min(2, optionCount);
        const rows = Math.ceil(optionCount / columns);
        const leftMargin = 14;
        const rightMargin = this.viewMode === '3d' ? 108 : 14;
        const topGap = 8;
        const rowGap = 8;
        const columnGap = 10;
        const buttonHeight = optionCount >= 4 ? 38 : 34;
        const buttonWidth = Math.floor((Viewport.width - leftMargin - rightMargin - columnGap) / columns);
        const labelHeight = 0;
        const totalHeight = labelHeight + topGap + rows * buttonHeight + (rows - 1) * rowGap;
        const topY = Viewport.height - totalHeight - 10;
        const buttons = [];

        for (let i = 0; i < optionCount; i++) {
            const column = i % columns;
            const row = Math.floor(i / columns);
            buttons.push({
                x: leftMargin + column * (buttonWidth + columnGap),
                y: topY + labelHeight + topGap + row * (buttonHeight + rowGap),
                width: buttonWidth,
                height: buttonHeight
            });
        }

        return buttons;
    }

    _handlePlayableAreaClick(clickedX, clickedY, qualityLineHeight, buttonHeight, answerSectionHeight) {
        const playableTop = (typeof UILayout !== 'undefined' && UILayout.playableTop)
            ? UILayout.playableTop
            : qualityLineHeight + buttonHeight;
        const playableBottom = Viewport.height - answerSectionHeight - 14;

        if (clickedY > playableTop && clickedY < playableBottom) {
            let handled = false;
            if (this.callbacks.onGameClick) {
                handled = this.callbacks.onGameClick(clickedX, clickedY);
            }

            if (!handled) {
                this.worldTargetX = clickedX + this.camera.x;
                this.worldTargetY = clickedY + this.camera.y;
                if (typeof dbg === 'function') dbg('CLICK', `move target set world=(${this.worldTargetX.toFixed(0)},${this.worldTargetY.toFixed(0)}) screen=(${clickedX.toFixed(0)},${clickedY.toFixed(0)}) playArea=${playableTop}-${playableBottom}`);
            }
        } else {
            if (typeof dbg === 'function') dbg('CLICK', `outside playable area screen=(${clickedX.toFixed(0)},${clickedY.toFixed(0)}) playArea=${playableTop}-${playableBottom}`);
        }
    }
}
