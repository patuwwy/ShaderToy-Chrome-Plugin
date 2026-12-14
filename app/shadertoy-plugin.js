/* global gShaderToy, window, document, Effect, gThemeName */

(function shadertoyPlugin() {
    'use strict';

    try {
        if (typeof window !== 'undefined' && !window.gShaderToy && typeof gShaderToy !== 'undefined' && gShaderToy) {
            window.gShaderToy = gShaderToy;
        }
    } catch (ignore) {}

    /**
     * Arrow keys time change (ms). 1 frame at 60fps (~16.67ms).
     *
     * @type {number}
     */
    var ARROW_KEY_TIMESHIFT = 1000 / 60,
        /**
         * Key name to store shader in LocalStorage.
         *
         * @const {string}
         */
        LOCALSTORAGE_SHADER_FORK_KEYNAME = 'forkedShaderStorage',
        STATE_STORAGE_KEY = 'STE-state',
        SHADER_PREVIEW_LOCATION = '/media/shaders/';

    function getPlayerElement() {
        return document.getElementById('sPlayer') || document.getElementById('player');
    }

    function getCanvasElement() {
        return document.getElementById('sViewport') ||
            document.getElementById('demogl') ||
            document.querySelector('.playerCanvas');
    }

    function getShaderInfoElement() {
        return document.getElementById('shaderInfo') || document.querySelector('#sPlayer + div');
    }

    function getLeftColumnContainer() {
        var container = document.querySelector('.container > .blockPlayer') ||
            document.querySelector('.container > .block0');
        if (container) {
            return container;
        }
        var playerEl = getPlayerElement();
        return playerEl ? playerEl.parentElement : null;
    }

    function getTitleElement() {
        return document.getElementById('sTitle') || document.getElementById('shaderTitle');
    }

    function getTagsElement() {
        return document.getElementById('sTags') || document.getElementById('shaderTags');
    }

    function getDescriptionElement() {
        return document.getElementById('sDescription') || document.getElementById('shaderDescription');
    }

    function getTimeElement() {
        return document.getElementById('sTime') || document.getElementById('myTime');
    }

    function getFramerateElement() {
        return document.getElementById('sFramerate') || document.getElementById('myFramerate');
    }

    function getPauseButtonElement() {
        return document.getElementById('sPause') || document.getElementById('myPauseButton');
    }

    function getPublishContainer() {
        var legacy = document.getElementById('shaderPublished');
        if (legacy) {
            return legacy;
        }
        var pub = document.getElementById('published');
        return pub ? pub.parentElement : null;
    }

    function getElementTextOrValue(el) {
        if (!el) {
            return '';
        }
        if ('value' in el && typeof el.value === 'string') {
            return el.value.trim();
        }
        return el.textContent ? el.textContent.trim() : '';
    }

    /**
     * Stores references to ShaderToy HTML elements.
     */
    var shaderToyElements = {
            leftColumnContainer: getLeftColumnContainer(),
            shaderInfo: getShaderInfoElement(),
            shaderPlayer: getPlayerElement(),
            shaderTags: getTagsElement(),
            shaderDescription: getDescriptionElement()
        },
        extensionElements = {},
        /**
         * Template for the readme.txt when you download a ZIP of a
         * single shader.
         *
         * @const {string}
         */
        ZIP_README_TEMPLATE =
            '"{friendlyName}" provided by {userName}\n' +
            '{href}\n' +
            '-------------------------------------------------------------\n' +
            '{tags}\n{description}\n' +
            '-------------------------------------------------------------\n' +
            'You can upload the JSON file of the shader using\n' +
            'https://github.com/patuwwy/ShaderToy-Chrome-Plugin\n';

    /**
     * ToyPlug.
     *
     * @contructor
     */
    class ToyPlug {
        state = {};
        constructor() {
            if (!this.initialized) {
                this.init();
            }

            this.initialized = true;
        }
        /**
         * Render a template by substituting {tag}s in #template from #values.
         * Tags in #template will be replaced only if there is a corresponding
         * element in #values.  Other tags will be left untouched.
         *
         * @param template {String} the template to fill in
         * @param values {Object} the values to fill in.
         */
        renderTemplate(template, values) {
            if (!template || typeof template !== 'string') {
                // Sane output for invalid input
                return '';
            }

            values = values || {};

            if (typeof values !== 'object') {
                // If invalid input, no changes.
                return template;
            }

            var result = template.replace(/{([^}]+)}/g, function(match, key) {
                return values[key] || match;
            });

            // Regularize line endings, in case one of the inputs used \r\n
            result = result.replace(/\r\n|\r/g, '\n');

            return result;
        }

        /**
         * @returns {boolean} True if current page is editor page.
         */
        isEditPage() {
            return document.location.href.match(/(.com\/view|.com\/new)/);
        }

        setRenderMode(mode) {
            if (this.editPage) {
                if (mode == 'default') {
                    this.editPage.setRenderMode('');

                    return;
                }

                this.editPage.setRenderMode('pixelated');
                this.editPage.setRenderMode('optimizespeed');

            }
        }

        /**
         * Inits ToyPlug functionality.
         */
        init() {
            this.syncThemeClass();
            this.state = JSON.parse(window.localStorage.getItem(STATE_STORAGE_KEY) || '{}');

            if (!this.state) {
                window.localStorage.setItem(STATE_STORAGE_KEY, JSON.stringify({}));
                this.state = {};
            }

            this.common = new ToyPlugCommon();

            if (this.isEditPage()) {
                this.editPage = new ToyPlugEditPage();
            }

            this.setListener();

            if (this.state && this.state.renderMode) {
                this.setRenderMode(this.state.renderMode);
            }
        }

        syncThemeClass() {
            const isDark = typeof gThemeName !== 'undefined' ? gThemeName === 'dark' : true;
            document.body.classList.toggle('ste-dark', isDark);
            document.body.classList.toggle('ste-classic', !isDark);

            if (window.ToyPlug && window.ToyPlug.monaco && window.ToyPlug.monaco.syncTheme) {
                window.ToyPlug.monaco.syncTheme();
            }
        }

        setListener() {
            document.addEventListener('STE:mainState:updated', (event) => {
                const detail = event.detail;

                if (detail && detail.renderMode) {
                    this.setRenderMode(detail.renderMode);
                }
            });
        }
    }

    /**
     * Provides functionality for every type of shadertoy page.
     *
     * @constructor
     */
    class ToyPlugCommon {
        /**
         * Download a blob to the user's disk.
         * @param filename {String} The filename to save
         * @param blob {Blob} The data to save
         */
        downloadBlob(filename, blob) {
            var link = window.document.createElement('a');

            link.href = window.URL.createObjectURL(blob);
            link.download = filename;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        }

        /**
         * Download a JSON file of the provided data
         */
        downloadJson(filename, data) {
            var blob = new window.Blob([ data ], { type: 'application/json' });

            this.downloadBlob(filename, blob);
        }
    }

    /**
     * Provides additional functionality to Shadertoy's edit page.
     *
     * @constructor
     */
    class ToyPlugEditPage {
        constructor() {
            this.init();
        }

        /**
         * Initializes.
         */
        init() {
            /**
             * Body class name for fullscreen edit.
             *
             * @type {string}
             */
            this.FULLSCREEN_MODE_CLASS = 'fullscreen-edit';

            /**
             * Main Shadertoy canvas (shader holder).
             *
             * @type {HTMLElement}
             */
            this.c = getCanvasElement();

            /**
             * Main Shadertoy canvas HTML id attribute.
             *
             * @type {string}
             */
            this.MAIN_SHADERTOY_DEMO_ID = (this.c && this.c.id) ? this.c.id : 'sViewport';

            /**
             * Current Shadertoy demo canvas resolution divider.
             *
             * @type {number}
             */
            this.currentDivider = 1;
            this.bindKeys();

            if (!this.createContainers()) {
                return;
            }

            // Create new UI controls
            this.timebar = new Timebar(this);
            this.mouseUniforms = new MouseUniforms(this);
            this.shaderStaticPreview = new ShaderStaticPreview();
            this.shaderDuplicator = new ShaderDuplicator();

            this.duplicateShader();
            this.downloadShader();
            this.downloadShaderAsZip();
            this.uploadShader();
            this.createRecordButton();

            this.anchorsMaker = new AnchorsMaker();
            this.performanceIndicators = new RenderMeters();

            window.addEventListener('resize', () => {
                this.multiplyRes(this.currentDivider);
            });
            document.addEventListener('fullscreenchange', () => {
                this.multiplyRes(this.currentDivider);
            });
            document.addEventListener('webkitfullscreenchange', () => {
                this.multiplyRes(this.currentDivider);
            });
        }

        /**
         * Creates containers for extension elements.
         */
        createContainers() {
            try {
                extensionElements.controlsContainer = document.createElement(
                    'div'
                );
                extensionElements.controlsContainer.classList.add(
                    'toyplug-controls-container'
                );
                const isDark = typeof gThemeName !== 'undefined' ? gThemeName === 'dark' : true;
                extensionElements.controlsContainer.classList.add(
                    isDark ? 'ste-theme-dark' : 'ste-theme-classic'
                );

                extensionElements.controlsContainerHeader = document.createElement(
                    'div'
                );
                extensionElements.controlsContainerHeader.classList.add(
                    'ste-header'
                );
                extensionElements.controlsContainer.appendChild(
                    extensionElements.controlsContainerHeader
                );

                extensionElements.timeWrapper = document.createElement('div');
                extensionElements.timeWrapper.classList.add('time-slider');
                extensionElements.controlsContainer.appendChild(
                    extensionElements.timeWrapper
                );

                extensionElements.mouseSlidersWrapper = document.createElement(
                    'div'
                );
                extensionElements.mouseSlidersWrapper.classList.add(
                    'mouse-uniforms'
                );
                extensionElements.controlsContainer.appendChild(
                    extensionElements.mouseSlidersWrapper
                );

                extensionElements.controlsContainerFooter = document.createElement(
                    'div'
                );
                extensionElements.controlsContainerFooter.classList.add(
                    'ste-footer'
                );
                extensionElements.controlsContainer.appendChild(
                    extensionElements.controlsContainerFooter
                );

                var leftColumn = shaderToyElements.leftColumnContainer || getLeftColumnContainer();
                var legacyShaderInfo = document.getElementById('shaderInfo');
                var modernShaderInfo = document.querySelector('#sPlayer + div');
                var playerEl = shaderToyElements.shaderPlayer || getPlayerElement();

                if (legacyShaderInfo && leftColumn) {
                    leftColumn.insertBefore(
                        extensionElements.controlsContainer,
                        legacyShaderInfo
                    );
                } else if (modernShaderInfo) {
                    // Prepend inside #sPlayer + div so Shadertoy's #sPlayer + div CSS rules keep matching
                    modernShaderInfo.insertBefore(
                        extensionElements.controlsContainer,
                        modernShaderInfo.firstChild
                    );
                } else if (leftColumn) {
                    if (playerEl && playerEl.parentNode === leftColumn) {
                        leftColumn.insertBefore(
                            extensionElements.controlsContainer,
                            playerEl.nextSibling
                        );
                    } else {
                        leftColumn.appendChild(extensionElements.controlsContainer);
                    }
                } else {
                    return false;
                }

                return true;
            } catch (e) {
                console.error(e);

                return false;
            }
        }

        /**
         * Changes Shader resolution.
         * Resolution calculation is based on divider.
         *
         * @param {number} multiplier
         */
        multiplyRes(multiplier) {
            var st = getShaderToy();
            if (!this.c || !st || !st.mEffect) {
                return;
            }

            var b = this.c.getBoundingClientRect(),
                n = {
                    w: Math.floor(b.width * multiplier * window.devicePixelRatio),
                    h: Math.floor(b.height * multiplier * window.devicePixelRatio)
                };

            var mE = st.mEffect;
            var xres = n.w;
            var yres = n.h;

            if (mE.mRO && typeof mE.mRO.unobserve === 'function' && st.mCanvas) {
                try {
                    mE.mRO.unobserve(st.mCanvas);
                } catch (ignore) {}
            }

            if (mE.mCanvas) {
                mE.mCanvas.setAttribute('width', xres);
                mE.mCanvas.setAttribute('height', yres);
                mE.mCanvas.width = xres;
                mE.mCanvas.height = yres;
            }
            mE.mXres = xres;
            mE.mYres = yres;

            if (typeof mE.ResizeBuffers === 'function') {
                try {
                    mE.ResizeBuffers(xres, yres);
                } catch (e) {
                    console.warn('[ShaderToy Plugin] mEffect.ResizeBuffers error:', e);
                }
            } else if (typeof mE.Resize === 'function') {
                try {
                    mE.Resize(xres, yres);
                } catch (e) {
                    console.warn('[ShaderToy Plugin] mEffect.Resize error:', e);
                }
            } else if (typeof mE.SetSize === 'function') {
                try {
                    mE.SetSize(xres, yres);
                } catch (e) {
                    console.warn('[ShaderToy Plugin] mEffect.SetSize error:', e);
                }
            } else if (typeof st.resize === 'function') {
                try {
                    st.resize(xres, yres);
                } catch (e) {
                    console.warn('[ShaderToy Plugin] gShaderToy.resize error:', e);
                }
            }

            if (typeof st.iSetResolution === 'function') {
                try {
                    st.iSetResolution(xres, yres);
                } catch (ignore) {}
            }
            this.currentDivider = multiplier;

            if (isShaderPaused()) {
                mE.mForceFrame = true;
                if (typeof mE.RequestFrame === 'function') {
                    try {
                        mE.RequestFrame();
                    } catch (ignore) {}
                } else if (typeof st.Render === 'function') {
                    try {
                        st.Render(false);
                    } catch (ignore) {}
                }
            }
        }

        /**
         * Changes time position.
         *
         * @param {number} timeshift. Time change value in ms.
         */
        changeTimePosition(timeShift) {
            var st = getShaderToy();
            var currentTime = (this.timebar && typeof this.timebar.getCurrentTime === 'function')
                ? this.timebar.getCurrentTime()
                : (st && typeof st.mTf === 'number' ? st.mTf : 0);
            var destTime = Math.max(0, currentTime + timeShift);

            updateShaderToyTime(destTime);
        }

        /**
         * Increases time position by one frame (or custom shift).
         *
         * @param {number} [shift] Time change value in ms.
         */
        increaseTimePosition(shift) {
            this.changeTimePosition(typeof shift === 'number' ? shift : ARROW_KEY_TIMESHIFT);
        }

        /**
         * Decreases time position by one frame (or custom shift).
         *
         * @param {number} [shift] Time change value in ms.
         */
        decreaseTimePosition(shift) {
            this.changeTimePosition(typeof shift === 'number' ? -shift : -ARROW_KEY_TIMESHIFT);
        }

        /**
         * Attaches additional keys support.
         */
        bindKeys() {
            var self = this,
                commentHistory = {
                    undoStack: [],
                    redoStack: [],
                    lastSnapshot: null,
                    isApplying: false
                };

            function isCommentTextArea(target) {
                return Boolean(target && (target.id === 'sCommentText' || target.id === 'commentTextArea'));
            }

            function getSnapshot(target) {
                return {
                    value: target.value,
                    start: target.selectionStart,
                    end: target.selectionEnd
                };
            }

            function applySnapshot(target, snapshot) {
                target.value = snapshot.value;
                if (typeof snapshot.start === 'number' && typeof snapshot.end === 'number') {
                    target.selectionStart = snapshot.start;
                    target.selectionEnd = snapshot.end;
                }
            }

            function pushSnapshot(stack, snapshot) {
                stack.push(snapshot);
                if (stack.length > 200) {
                    stack.shift();
                }
            }

            document.addEventListener('focusin', function(e) {
                if (isCommentTextArea(e.target)) {
                    commentHistory.lastSnapshot = getSnapshot(e.target);
                }
            }, true);

            document.addEventListener('input', function(e) {
                if (!isCommentTextArea(e.target)) {
                    return;
                }

                var currentSnapshot = getSnapshot(e.target);

                if (commentHistory.isApplying) {
                    commentHistory.lastSnapshot = currentSnapshot;
                    return;
                }

                if (!commentHistory.lastSnapshot) {
                    commentHistory.lastSnapshot = currentSnapshot;
                    return;
                }

                if (commentHistory.lastSnapshot.value !== currentSnapshot.value) {
                    pushSnapshot(commentHistory.undoStack, commentHistory.lastSnapshot);
                    commentHistory.redoStack = [];
                }

                commentHistory.lastSnapshot = currentSnapshot;
            }, true);

            document.addEventListener('keydown', function(e) {
                var target = e.target,
                    key = (e.key || '').toLowerCase(),
                    code = e.code || '',
                    activeElement = document.activeElement,
                    isCmdOrCtrl = e.ctrlKey || e.metaKey,
                    isUndoShortcut = isCmdOrCtrl && !e.altKey && !e.shiftKey && (key === 'z' || code === 'KeyZ'),
                    isRedoShortcut = isCmdOrCtrl && !e.altKey && (
                        key === 'y' || code === 'KeyY' ||
                        (e.shiftKey && (key === 'z' || code === 'KeyZ'))
                    ),
                    st = getShaderToy(),
                    isCodeEditorTarget =
                        (target && target.closest && target.closest('#editor .CodeMirror')) ||
                        (activeElement && activeElement.closest && activeElement.closest('#editor .CodeMirror')) ||
                        (st && st.mCodeEditor && typeof st.mCodeEditor.hasFocus === 'function' && st.mCodeEditor.hasFocus());

                if ((isUndoShortcut || isRedoShortcut) && isCommentTextArea(target)) {
                    var fromStack = isUndoShortcut ? commentHistory.undoStack : commentHistory.redoStack,
                        toStack = isUndoShortcut ? commentHistory.redoStack : commentHistory.undoStack,
                        nextSnapshot = fromStack.pop();

                    e.preventDefault();
                    e.stopPropagation();
                    e.stopImmediatePropagation();

                    if (nextSnapshot) {
                        pushSnapshot(toStack, getSnapshot(target));
                        commentHistory.isApplying = true;
                        applySnapshot(target, nextSnapshot);
                        commentHistory.isApplying = false;
                        commentHistory.lastSnapshot = getSnapshot(target);
                    }

                    return;
                }

                // Keep undo/redo scoped to the shader code editor and prevent
                // browser-level history from jumping into other text fields.
                if ((isUndoShortcut || isRedoShortcut) && isCodeEditorTarget && st && st.mCodeEditor) {
                    e.preventDefault();
                    e.stopPropagation();
                    st.mCodeEditor.execCommand(isUndoShortcut ? 'undo' : 'redo');
                    st.mCodeEditor.focus();
                    return;
                }

                var which = e.which,
                    code = e.code;
                if (e.target && (e.target === self.c || e.target.id === self.MAIN_SHADERTOY_DEMO_ID || e.target.id === 'sViewport' || e.target.id === 'demogl')) {
                    console.log(e);
                    // Alt (or Cmd) + ...
                    if (e.altKey || e.metaKey) {
                        // 1...9 Keys
                        if (which === Math.max(49, Math.min(57, which))) {
                            if (!e.shiftKey) {
                                self.multiplyRes(1 / (which - 48))
                            } else {
                                self.multiplyRes(which - 48);
                            }
                        }
                        if (e.key === 'ArrowUp' && st) {
                            st.pauseTime();
                        }
                        if (e.key === 'ArrowDown' && st) {
                            st.resetTime();
                        }
                        if (e.key === 'ArrowRight') {
                            e.preventDefault();
                            var rightShift = e.shiftKey ? 1000 : ARROW_KEY_TIMESHIFT;
                            self.increaseTimePosition(rightShift);
                        }
                        if (e.key === 'ArrowLeft') {
                            e.preventDefault();
                            var leftShift = e.shiftKey ? 1000 : ARROW_KEY_TIMESHIFT;
                            self.decreaseTimePosition(leftShift);
                        }
                    }

                    // shift + ctrl + s
                    if (e.ctrlKey && e.shiftKey && (e.which === 83 || code === 'KeyS' || key === 's')) {
                        self.takeScreenShot();
                    }

                    // alt + shift + r or ctrl + shift + r
                    var isRecordShortcut = (e.altKey && e.shiftKey && (code === 'KeyR' || key === 'r' || e.which === 82)) ||
                        (e.ctrlKey && e.shiftKey && (code === 'KeyR' || key === 'r' || e.which === 82));
                    if (isRecordShortcut) {
                        e.preventDefault();
                        self.switchRecording();
                    }
                } else if (self.isRecording && ((e.altKey && e.shiftKey && (code === 'KeyR' || key === 'r' || e.which === 82)) ||
                    (e.ctrlKey && e.shiftKey && (code === 'KeyR' || key === 'r' || e.which === 82)))) {
                    e.preventDefault();
                    self.switchRecording();
                }
                // shift + ctrl + enter
                if (e.which === 13 && e.shiftKey && e.ctrlKey) {
                    self.toggleFullScreenEdit();
                }
            });
        }

        /**
         * Toggles fullscreen edit mode.
         */
        toggleFullScreenEdit() {
            var isFS = document.body.classList.contains(
                this.FULLSCREEN_MODE_CLASS
            );

            if (document.webkitIsFullScreen) {
                document.webkitExitFullscreen();
            }

            document.body.classList[isFS ? 'remove' : 'add'](
                this.FULLSCREEN_MODE_CLASS
            );
            this.multiplyRes(this.currentDivider);
        }

        setRenderMode(mode) {
            if (!this.c) {
                this.c = getCanvasElement();
            }
            if (this.c) {
                this.c.style.imageRendering = mode;
            }
        }

        takeScreenShot() {
            var imageData = null,
                currentDivider = this.currentDivider,
                paused = isShaderPaused();

            if (!paused) {
                setShaderPaused(true);
            }

            this.multiplyRes(currentDivider * 0.25);

            window.setTimeout(function getImageData() {
                var st = getShaderToy();
                if (st && st.mEffect && st.mEffect.mGLContext) {
                    imageData = st.mEffect.mGLContext.canvas.toDataURL('image/png');
                }
            }, 100);

            window.setTimeout(
                function() {
                    var st = getShaderToy(),
                        link = document.createElement('a'),
                        clickEvent = new window.MouseEvent('click', {
                            view: window,
                            bubbles: true,
                            cancelable: false
                        }),
                        titleElem = getTitleElement(),
                        title = getElementTextOrValue(titleElem) ||
                            (st && st.mInfo && (st.mInfo.name || st.mInfo.id)) ||
                            'shadertoy',
                        safeTitle = title.replace(/[^a-zA-Z0-9_\-]/g, '_'),
                        filename =
                            safeTitle +
                            '_' +
                            new Date().toJSON().slice(0, 10) +
                            '_' +
                            new Date().toTimeString().split(' ')[0].replace(/:/g, '-') +
                            '.png';

                    if (imageData) {
                        link.setAttribute('href', imageData);
                        link.setAttribute('download', filename);
                        link.dispatchEvent(clickEvent);
                    }
                    this.decreaseRes(currentDivider);

                    if (!paused) {
                        setShaderPaused(false);
                    }
                }.bind(this),
                1000
            );
        }

        startRecording() {
            if (this.isRecording) {
                return;
            }

            var st = getShaderToy();
            var canvas = (st && st.mEffect && st.mEffect.mCanvas) ||
                (st && st.mEffect && st.mEffect.mGLContext && st.mEffect.mGLContext.canvas) ||
                getCanvasElement() ||
                this.c;

            if (!canvas) {
                console.error('[ShaderToy Plugin] Canvas element not found.');
                window.alert('Cannot record: ShaderToy canvas element not found.');
                return;
            }

            var targetFps = parseInt(this.fpsSelect ? this.fpsSelect.value : 60, 10) || 60;
            var width = canvas.width - (canvas.width % 2);
            var height = canvas.height - (canvas.height % 2);

            if (this.recordButton) {
                this.recordButton.classList.add('recording-active');
                if (this.recordButtonLabel) {
                    this.recordButtonLabel.textContent = 'STOP';
                }
            }
            if (this.fpsSelect) {
                this.fpsSelect.disabled = true;
            }

            this.isRecording = true;
            this.recordedFrameCount = 0;
            this.targetFps = targetFps;

            this.showRecordingIndicator(targetFps);

            // Preferred mode: WebCodecs + WebMMuxer for deterministic frame-accurate recording
            var WebMMuxerClass = window.WebMMuxer || (typeof window !== 'undefined' ? window.WebMMuxer : null);
            if (typeof window.VideoEncoder !== 'undefined' && WebMMuxerClass) {
                this.startDeterministicRecording(canvas, width, height, targetFps);
            } else if (typeof window.VideoEncoder === 'undefined') {
                console.warn('[ShaderToy Plugin] VideoEncoder (WebCodecs) not supported, using MediaRecorder fallback.');
                this.startMediaRecorderFallback(canvas, targetFps);
            } else {
                console.error('[ShaderToy Plugin] WebMMuxer not found on window. Ensure webm-muxer.js is loaded.');
                window.alert('WebMMuxer library is still loading or not found. Please refresh the page and try again.');
                this.stopRecording();
            }
        }

        startDeterministicRecording(canvas, width, height, targetFps) {
            var self = this;
            try {
                var WebMMuxerClass = window.WebMMuxer || (typeof window !== 'undefined' ? window.WebMMuxer : null);
                if (!WebMMuxerClass) {
                    throw new Error('WebMMuxer not available on window');
                }

                console.info('[ShaderToy Plugin] Initializing deterministic recording:', {
                    width: width,
                    height: height,
                    targetFps: targetFps
                });

                var muxer = new WebMMuxerClass.Muxer({
                    target: new WebMMuxerClass.ArrayBufferTarget(),
                    video: {
                        codec: 'V_VP9',
                        width: width,
                        height: height,
                        frameRate: targetFps
                    }
                });

                var bitrate = Math.min(60000000, Math.max(8000000, Math.round(width * height * targetFps * 0.15)));
                var encoder = new window.VideoEncoder({
                    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
                    error: (e) => console.error('[ShaderToy Plugin] VideoEncoder error:', e)
                });

                try {
                    encoder.configure({
                        codec: 'vp09.00.10.08',
                        width: width,
                        height: height,
                        bitrate: bitrate,
                        framerate: targetFps
                    });
                } catch (vp9Err) {
                    console.warn('[ShaderToy Plugin] VP9 configuration failed, trying vp8:', vp9Err);
                    encoder.configure({
                        codec: 'vp8',
                        width: width,
                        height: height,
                        bitrate: bitrate,
                        framerate: targetFps
                    });
                }

                this.videoEncoder = encoder;
                this.webmMuxer = muxer;
                this.recordingCanvas = canvas;
                this.isDeterministic = true;
                this.recordedFrameCount = 0;

                this.wasPaused = isShaderPaused();
                if (!this.wasPaused) {
                    setShaderPaused(true);
                }

                var isLoop = !!(this.timebar && this.timebar.loop);
                var loopMinMs = isLoop ? (parseFloat(this.timebar.minValueInput.value) * 1000) : 0;
                var loopMaxMs = isLoop ? (parseFloat(this.timebar.maxValueInput.value) * 1000) : 0;
                if (isLoop && (isNaN(loopMinMs) || isNaN(loopMaxMs) || loopMaxMs <= loopMinMs)) {
                    isLoop = false;
                }
                var loopDurationMs = isLoop ? (loopMaxMs - loopMinMs) : 0;

                var st = getShaderToy();
                var startTimeMs;
                if (isLoop) {
                    startTimeMs = loopMinMs;
                } else {
                    startTimeMs = (st && st.mEffect && typeof st.mEffect.mTf === 'number')
                        ? st.mEffect.mTf
                        : ((st && typeof st.mTf === 'number')
                            ? st.mTf
                            : ((st && st.mEffect && typeof st.mEffect.mTOffset === 'number')
                                ? st.mEffect.mTOffset
                                : 0));
                }

                var dtMs = 1000 / targetFps,
                    dtSec = 1.0 / targetFps,
                    frameIndex = 0,
                    virtualTimeMs = startTimeMs;

                // Override getRealTime so any internal Shadertoy timing uses our virtual deterministic time
                var origGetRealTime = window.getRealTime;
                this.origGetRealTime = origGetRealTime;
                window.getRealTime = function() {
                    return virtualTimeMs;
                };

                var stepFrame = () => {
                    if (!self.isRecording) {
                        return;
                    }

                    var elapsedMs = frameIndex * dtMs;
                    var frameTimeMs = isLoop
                        ? (loopMinMs + (elapsedMs % loopDurationMs))
                        : (startTimeMs + elapsedMs);
                    virtualTimeMs = frameTimeMs;

                    var curSt = getShaderToy();
                    if (curSt) {
                        var currentFrameNumber = Math.round(frameTimeMs / 1000 * targetFps);
                        safeSet(curSt, 'mTOffset', frameTimeMs);
                        safeSet(curSt, 'mTo', frameTimeMs - dtMs);
                        safeSet(curSt, 'mTf', frameTimeMs);
                        safeSet(curSt, 'mFpsFrame', currentFrameNumber);
                        safeSet(curSt, 'mRestarted', false);
                        safeSet(curSt, 'mForceFrame', true);

                        if (curSt.mEffect) {
                            if (typeof curSt.mEffect.SetTime === 'function') {
                                try {
                                    curSt.mEffect.SetTime(frameTimeMs / 1000);
                                } catch (ignore) {}
                            }
                            safeSet(curSt.mEffect, 'mTOffset', frameTimeMs);
                            safeSet(curSt.mEffect, 'mTo', frameTimeMs - dtMs);
                            safeSet(curSt.mEffect, 'mTf', frameTimeMs);
                            safeSet(curSt.mEffect, 'mFpsTo', frameTimeMs - dtMs);
                            safeSet(curSt.mEffect, 'mFpsFrame', currentFrameNumber);
                            safeSet(curSt.mEffect, 'mFrame', currentFrameNumber);
                            safeSet(curSt.mEffect, 'mRestarted', false);
                            safeSet(curSt.mEffect, 'mForceFrame', true);

                            if (curSt.mEffect.mPasses) {
                                for (var p = 0; p < curSt.mEffect.mPasses.length; p++) {
                                    safeSet(curSt.mEffect.mPasses[p], 'mFrame', currentFrameNumber);
                                }
                            }
                        }

                        // Explicitly render this frame to canvas
                        var rendered = false;
                        if (typeof curSt.Render === 'function') {
                            try {
                                curSt.Render(true);
                                rendered = true;
                            } catch (e) {
                                console.warn('[ShaderToy Plugin] gShaderToy.Render error:', e);
                            }
                        }

                        if (!rendered && curSt.mEffect && typeof curSt.mEffect.Paint === 'function') {
                            try {
                                curSt.mEffect.Paint(frameTimeMs / 1000, dtSec, targetFps, 0, 0, 0, 0, false);
                                rendered = true;
                            } catch (e2) {
                                console.warn('[ShaderToy Plugin] mEffect.Paint error:', e2);
                            }
                        }

                        updateInputsTime(frameTimeMs);
                    }

                    // Update Shadertoy native time display and plugin slider while paused for recording
                    var myTimeEl = getTimeElement();
                    if (myTimeEl) {
                        myTimeEl.textContent = (frameTimeMs / 1000).toFixed(2);
                    }
                    if (self.timebar && self.timebar.sliderInput) {
                        self.timebar.sliderInput.value = frameTimeMs;
                    }

                    // Flush GPU draw queue so the WebGL canvas has finished all pixels
                    var gl = (curSt && curSt.mEffect && curSt.mEffect.mGLContext) ||
                        (canvas && (canvas.getContext('webgl2') || canvas.getContext('webgl')));
                    if (gl && typeof gl.finish === 'function') {
                        gl.finish();
                    }

                    try {
                        var timestampUs = Math.round(frameIndex * (1000000 / targetFps)),
                            isKey = (frameIndex % (targetFps * 2) === 0),
                            recCanvas = self.recordingCanvas || (curSt && curSt.mCanvas) || canvas,
                            frameOpts = { timestamp: timestampUs };

                        if (recCanvas.width !== width || recCanvas.height !== height) {
                            frameOpts.visibleRect = { x: 0, y: 0, width: width, height: height };
                        }

                        var videoFrame = new window.VideoFrame(recCanvas, frameOpts);

                        encoder.encode(videoFrame, { keyFrame: isKey });
                        videoFrame.close();

                        frameIndex++;
                        self.recordedFrameCount = frameIndex;

                        var virtualSec = (frameIndex / targetFps).toFixed(2);
                        self.updateRecordingHUD(frameIndex, targetFps, virtualSec);

                        if (frameIndex % 30 === 0 || frameIndex === 1) {
                            console.log('[ShaderToy Plugin] Recorded frame ' + frameIndex + ' (' + virtualSec + 's)');
                        }

                        var scheduleNext = () => {
                            if (!self.isRecording) {
                                return;
                            }
                            if (encoder.encodeQueueSize > 8) {
                                window.setTimeout(scheduleNext, 10);
                            } else {
                                // Yield via requestAnimationFrame so browser paints frame on screen
                                window.requestAnimationFrame(stepFrame);
                            }
                        };

                        scheduleNext();
                    } catch (encodeErr) {
                        console.error('[ShaderToy Plugin] Frame encode error:', encodeErr);
                        self.stopRecording();
                    }
                };

                // Kick off the deterministic frame-by-frame loop
                stepFrame();
            } catch (err) {
                console.error('[ShaderToy Plugin] Deterministic recording failed to init:', err);
                window.alert('Deterministic recording initialization failed: ' + err.message);
                this.stopRecording();
            }
        }

        startMediaRecorderFallback(canvas, targetFps) {
            var captureStream = canvas.captureStream || canvas.mozCaptureStream;
            if (typeof captureStream !== 'function' || typeof window.MediaRecorder === 'undefined') {
                console.error('[ShaderToy Plugin] MediaRecorder not supported.');
                window.alert('Video recording is not supported in this browser.');
                this.isRecording = false;
                return;
            }

            var stream = null;
            try {
                stream = captureStream.call(canvas, targetFps);
            } catch (e) {
                stream = captureStream.call(canvas);
            }

            if (!stream) {
                this.isRecording = false;
                return;
            }

            if (isShaderPaused()) {
                setShaderPaused(false);
            }

            var mimeType = '',
                candidateTypes = [
                    'video/webm;codecs=vp9',
                    'video/webm;codecs=vp8',
                    'video/webm',
                    'video/mp4;codecs=avc1',
                    'video/mp4'
                ];

            if (typeof window.MediaRecorder.isTypeSupported === 'function') {
                for (var i = 0; i < candidateTypes.length; i++) {
                    if (window.MediaRecorder.isTypeSupported(candidateTypes[i])) {
                        mimeType = candidateTypes[i];
                        break;
                    }
                }
            }

            var recorderOptions = mimeType ? { mimeType: mimeType } : {},
                mediaRecorder = null;

            try {
                mediaRecorder = new window.MediaRecorder(stream, recorderOptions);
            } catch (recErr) {
                mediaRecorder = new window.MediaRecorder(stream);
            }

            this.mediaRecorder = mediaRecorder;
            this.recordedChunks = [];
            this.isDeterministic = false;

            mediaRecorder.ondataavailable = (event) => {
                if (event.data && event.data.size > 0) {
                    this.recordedChunks.push(event.data);
                }
            };

            mediaRecorder.onstop = () => {
                if (!this.recordedChunks || this.recordedChunks.length === 0) {
                    return;
                }
                var actualMime = mediaRecorder.mimeType || mimeType || 'video/webm',
                    ext = actualMime.indexOf('mp4') !== -1 ? '.mp4' : '.webm',
                    blob = new window.Blob(this.recordedChunks, { type: actualMime });
                this.recordedChunks = [];
                this.downloadRecordingBlob(blob, ext, targetFps);
            };

            mediaRecorder.start(250);
        }

        stopRecording() {
            if (!this.isRecording) {
                return;
            }

            this.isRecording = false;

            if (this.origGetRealTime) {
                window.getRealTime = this.origGetRealTime;
                this.origGetRealTime = null;
            }

            if (this.wasPaused === false && isShaderPaused()) {
                setShaderPaused(false);
            }

            if (this.recordButton) {
                this.recordButton.classList.remove('recording-active');
                if (this.recordButtonLabel) {
                    this.recordButtonLabel.textContent = 'REC';
                }
            }
            if (this.fpsSelect) {
                this.fpsSelect.disabled = false;
            }
            this.removeRecordingIndicator();

            if (this.isDeterministic && this.videoEncoder && this.webmMuxer) {
                var encoder = this.videoEncoder,
                    muxer = this.webmMuxer,
                    targetFps = this.targetFps || 60;

                this.videoEncoder = null;
                this.webmMuxer = null;

                (async () => {
                    try {
                        await encoder.flush();
                        encoder.close();
                        muxer.finalize();

                        var buffer = muxer.target.buffer,
                            blob = new window.Blob([buffer], { type: 'video/webm' });

                        this.downloadRecordingBlob(blob, '.webm', targetFps);
                    } catch (finalizeErr) {
                        console.error('[ShaderToy Plugin] Error finalizing video:', finalizeErr);
                    }
                })();
            } else if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
                try {
                    if (typeof this.mediaRecorder.requestData === 'function') {
                        this.mediaRecorder.requestData();
                    }
                } catch (ignore) {}
                try {
                    this.mediaRecorder.stop();
                } catch (e) {
                    console.error('[ShaderToy Plugin] MediaRecorder.stop failed:', e);
                }
            }
        }

        downloadRecordingBlob(blob, ext, fps) {
            var st = getShaderToy(),
                titleElem = getTitleElement(),
                title = getElementTextOrValue(titleElem) ||
                    (st && st.mInfo && (st.mInfo.name || st.mInfo.id)) ||
                    'shadertoy',
                safeTitle = title.replace(/[^a-zA-Z0-9_\-]/g, '_'),
                now = new Date(),
                timestamp = now.getFullYear() + '-' +
                    String(now.getMonth() + 1).padStart(2, '0') + '-' +
                    String(now.getDate()).padStart(2, '0') + '_' +
                    String(now.getHours()).padStart(2, '0') + '-' +
                    String(now.getMinutes()).padStart(2, '0') + '-' +
                    String(now.getSeconds()).padStart(2, '0'),
                filename = safeTitle + '_' + timestamp + '_' + fps + 'fps' + ext;

            var link = document.createElement('a'),
                url = window.URL.createObjectURL(blob);

            link.href = url;
            link.download = filename;
            link.style.display = 'none';
            document.body.appendChild(link);
            link.click();

            window.setTimeout(() => {
                if (link.parentNode) {
                    link.parentNode.removeChild(link);
                }
                window.URL.revokeObjectURL(url);
            }, 30000);
        }

        switchRecording() {
            if (this.isRecording) {
                this.stopRecording();
            } else {
                this.startRecording();
            }
        }

        createRecordButton() {
            var group = document.createElement('div'),
                recordBtn = document.createElement('div'),
                dot = document.createElement('span'),
                label = document.createElement('span'),
                fpsSelect = document.createElement('select');

            group.className = 'ste-record-control-group';

            recordBtn.className = 'formButton formButton-extension ste-record-btn';
            recordBtn.title = 'Record shader video (ALT + SHIFT + R)';

            dot.className = 'ste-record-btn-dot';
            label.className = 'ste-record-btn-label';
            label.textContent = 'REC';

            recordBtn.appendChild(dot);
            recordBtn.appendChild(label);

            fpsSelect.className =
                'formButton formButton-extension ste-record-fps-select';
            fpsSelect.title = 'Target video recording FPS';

            [50, 60, 120, 144, 240].forEach((fps) => {
                var opt = document.createElement('option');
                opt.value = fps;
                opt.textContent = fps + ' fps';
                if (fps === 60) {
                    opt.selected = true;
                }
                fpsSelect.appendChild(opt);
            });

            group.appendChild(recordBtn);
            group.appendChild(fpsSelect);

            if (extensionElements.controlsContainerFooter) {
                extensionElements.controlsContainerFooter.appendChild(group);
            }

            recordBtn.addEventListener('click', () => {
                this.switchRecording();
            });

            this.recordButton = recordBtn;
            this.recordButtonLabel = label;
            this.fpsSelect = fpsSelect;
        }

        showRecordingIndicator(fps) {
            this.removeRecordingIndicator();

            var container = getPlayerElement() || document.body,
                badge = document.createElement('div'),
                dot = document.createElement('span'),
                label = document.createElement('span'),
                fpsBadge = document.createElement('span'),
                timer = document.createElement('span'),
                stopBtn = document.createElement('button');

            badge.className = 'ste-recording-badge';
            badge.title = 'Recording in progress. Click to stop (or press Alt + Shift + R)';

            dot.className = 'ste-recording-dot';
            label.className = 'ste-recording-label';
            label.textContent = 'REC';

            fpsBadge.className = 'ste-recording-fps-badge';
            fpsBadge.textContent = '[' + fps + ' FPS]';

            timer.className = 'ste-recording-timer';
            timer.textContent = 'Frames: 0 (0.00s)';

            stopBtn.className = 'ste-recording-stop-btn';
            stopBtn.type = 'button';
            stopBtn.textContent = 'Stop';

            badge.appendChild(dot);
            badge.appendChild(label);
            badge.appendChild(fpsBadge);
            badge.appendChild(timer);
            badge.appendChild(stopBtn);

            badge.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.stopRecording();
            });

            container.appendChild(badge);
            this.recordingBadge = badge;
            this.recordingHUDTimer = timer;
        }

        updateRecordingHUD(frameCount, fps, virtualSec) {
            if (this.recordingHUDTimer) {
                this.recordingHUDTimer.textContent = 'Frames: ' + frameCount + ' (' + virtualSec + 's)';
            }
        }

        removeRecordingIndicator() {
            if (this.recordingBadge && this.recordingBadge.parentNode) {
                this.recordingBadge.parentNode.removeChild(this.recordingBadge);
                this.recordingBadge = null;
            }
            this.recordingHUDTimer = null;
        }

        duplicateShader() {
            var publishWrapper = getPublishContainer(),
                duplicate = document.createElement('div');

            if (publishWrapper) {
                duplicate.classList.add('formButton');
                duplicate.classList.add('formButton-extension');
                duplicate.textContent = 'Save as new draft';

                extensionElements.controlsContainerFooter.appendChild(
                    duplicate
                );

                duplicate.addEventListener('click', function() {
                    var st = getShaderToy();
                    if (!st) {
                        return;
                    }
                    if (
                        (st.mNeedsSave &&
                            window.confirm(
                                'Current shader will be saved as new draft. Page will be reloaded. Continue?'
                            )) ||
                        !st.mNeedsSave
                    ) {
                        st.mInfo.username = 'None';
                        st.mInfo.id = '-1';
                        var publishedEl = document.getElementById('published');
                        if (publishedEl) {
                            publishedEl.value = '0';
                        }
                        if (typeof window.openSubmitShaderForm === 'function') {
                            window.openSubmitShaderForm(false);
                        } else {
                            var saveBtn = document.getElementById('saveButton');
                            if (saveBtn) {
                                saveBtn.click();
                            }
                        }
                    }
                });
            }
        }

        /**
         * Create the UI controls to download the JSON file of the current shader
         */
        downloadShader() {
            var download = document.createElement('div');

            download.classList.add('formButton');
            download.classList.add('formButton-extension');
            download.textContent = 'Export';

            extensionElements.controlsContainerFooter.appendChild(download);

            download.addEventListener(
                'click',
                function onDownloadButtonClick() {
                    var st = getShaderToy();
                    if (!st) {
                        return;
                    }
                    var name = st.mInfo.id;

                    if (name === '-1') {
                        name = 'default';
                    }

                    window.ToyPlug.common.downloadJson(
                        name + '.json',
                        JSON.stringify(st.Save())
                    );
                }
            );
        }

        /**
         * Create the UI controls to download a ZIP of the current shader
         */
        downloadShaderAsZip() {
            /**
             * Callback to prepare and download a ZIP of the current shader
             */
            function onDownloadAsZipClick() {
                var st = getShaderToy();
                if (!st) {
                    return;
                }
                var id = st.mInfo.id,
                    friendlyName =
                        st.mInfo.name || 'ShaderToy shader ' + id,
                    username = st.mInfo.username || 'unknown',
                    filename =
                        window.sanitizeFilename(username) +
                        ' - ' +
                        window.sanitizeFilename(friendlyName),
                    tags = [],
                    tagsString = '',
                    description,
                    readme,
                    zip;

                if (id === '-1') {
                    id = 'default';
                }

                // Pull from the live tags and description fields, if provided,
                // rather than just from mInfo.  This permits
                // stuffing information (e.g., release party) into the
                // readme without having to hand-edit, and without needing
                // write access to the shader.
                // Get the tags from the tag box, with a fallback to the
                // ShaderToy info.
                var tagsEl = shaderToyElements.shaderTags || getTagsElement();
                if (tagsEl && tagsEl.value) {
                    tags = tagsEl.value.split(/\s*,\s*/);
                }

                if (tags.length === 0) {
                    tags = st.mInfo.tags;
                }

                // Add the tags to the README
                if (Array.isArray(tags) && tags.length !== 0) {
                    tagsString = 'Tags: ' + tags.join(', ') + '\n';
                }

                // Get the description from the textarea, with a fallback
                // to the ShaderToy info
                var descEl = shaderToyElements.shaderDescription || getDescriptionElement();
                if (descEl && descEl.value) {
                    description = descEl.value;
                } else {
                    description = st.mInfo.description;
                }

                readme = window.ToyPlug.renderTemplate(ZIP_README_TEMPLATE, {
                    friendlyName: friendlyName,
                    userName: username,
                    href: window.location.href,
                    tags: tagsString,
                    description: description
                });

                // Build the ZIP.  Tweaked from the JSZip example.
                zip = JSZip();
                zip.file('readme.txt', readme, { binary: false });
                zip.file(
                    id + '.json',
                    JSON.stringify(st.Save()),
                    { binary: false }
                );

                // Save the ZIP
                zip.generateAsync({ type: 'blob' }).then(
                    function(content) {
                        window.ToyPlug.common.downloadBlob(
                            filename + '.zip',
                            content
                        );
                    },
                    function() {
                        window.alert("Couldn't save ZIP"); // jshint ignore: line
                    }
                );
            } // onDownloadAsZipClick()

            // Put it down by the Fork button since it is a less-common function
            var shaderInfoEl = shaderToyElements.shaderInfo || getShaderInfoElement();
            if (shaderInfoEl) {
                let download = document.createElement('div');

                download.classList.add(
                    'formButton',
                    'formButton-extension',
                    'download-zip'
                );
                download.textContent = 'Export ZIP';

                extensionElements.controlsContainerFooter.appendChild(download);
                download.addEventListener('click', onDownloadAsZipClick);
            }
        }

        uploadShader() {
            var container = getPublishContainer(),
                upload = document.createElement('div');

            if (container) {
                upload.classList.add('formButton');
                upload.classList.add('formButton-extension');
                upload.textContent = 'Import';

                extensionElements.controlsContainerFooter.appendChild(upload);

                upload.addEventListener(
                    'click',
                    function onUploadButtonClick() {
                        var fileInput = document.createElement('input');

                        fileInput.type = 'file';
                        fileInput.addEventListener(
                            'change',
                            function onInputChange() {
                                var file = this.files[0],
                                    reader = new window.FileReader();

                                reader.onload = function onFileLoaded() {
                                    var text = reader.result;
                                    var st = getShaderToy();
                                    if (!st) {
                                        return;
                                    }

                                    try {
                                        if (
                                            st.mEffect &&
                                            Array.isArray(st.mEffect.mPasses) &&
                                            typeof st.mEffect.DestroyPass === 'function'
                                        ) {
                                            while (st.mEffect.mPasses.length) {
                                                st.mEffect.DestroyPass(0);
                                            }
                                        }

                                        var afterImportLoad = function() {
                                            if (
                                                window.ToyPlug &&
                                                window.ToyPlug.monaco &&
                                                typeof window.ToyPlug.monaco.syncActiveDocToMonaco === 'function'
                                            ) {
                                                window.ToyPlug.monaco.syncActiveDocToMonaco();
                                            }
                                            if (typeof st.CompileLoaded === 'function') {
                                                st.CompileLoaded();
                                            }
                                        };

                                        var loadRes = st.Load(JSON.parse(text));
                                        if (loadRes && typeof loadRes.then === 'function') {
                                            loadRes.then(afterImportLoad).catch(function() {
                                                window.alert('Failed to load shader!');
                                            });
                                        } else {
                                            afterImportLoad();
                                        }
                                    } catch (error) {
                                        window.alert('Failed to load shader!');
                                    }
                                };

                                reader.readAsText(file);
                                container.removeChild(fileInput);
                            }
                        );

                        container.appendChild(fileInput);
                        fileInput.click();
                    }
                );
            }
        }

        f_display_editor(s_selector, monaco) {
            this.state = this.state || {};

            var o_monaco = window.ToyPlug && window.ToyPlug.monaco;
            var b_was_monaco = !!(this.state && this.state.monaco === true);

            if (monaco && this.syncActiveDocToMonaco) {
                this.syncActiveDocToMonaco();
            } else if (monaco && o_monaco && o_monaco.syncActiveDocToMonaco) {
                o_monaco.syncActiveDocToMonaco();
            }

            if (!monaco && b_was_monaco) {
                if (o_monaco && typeof o_monaco.deactivateInlineWidgets === 'function') {
                    o_monaco.deactivateInlineWidgets();
                }
                if (this.forceSyncMonacoToActiveDoc) {
                    this.forceSyncMonacoToActiveDoc();
                } else if (o_monaco && o_monaco.forceSyncMonacoToActiveDoc) {
                    o_monaco.forceSyncMonacoToActiveDoc();
                }
            }

            this.state.monaco = monaco;
            if (o_monaco) {
                o_monaco.state = o_monaco.state || {};
                o_monaco.state.monaco = monaco;
            }

            var st = getShaderToy();

            if (monaco && st && st.mLiveEdit && typeof st.mLiveEdit.isActive === 'function' && st.mLiveEdit.isActive()) {
                st.mLiveEdit.end();
            }

            if (!monaco && st && st.mCodeEditor && st.mPass[st.mActiveDoc]) {
                var o_active_doc = st.mPass[st.mActiveDoc].mDocs;

                if (st.mCodeEditor.getDoc && st.mCodeEditor.swapDoc && st.mCodeEditor.getDoc() !== o_active_doc) {
                    st.mCodeEditor.swapDoc(o_active_doc);
                }
            }

            Array.prototype.slice.apply(document.querySelectorAll('#editorManager .tab'))
                .forEach(o => o.classList.remove('selected'));

            var a_editor_tabs = document.querySelectorAll('#editorManager > .tab');
            if (!a_editor_tabs.length) {
                a_editor_tabs = document.querySelectorAll('#editorManager > div');
            }
            if (a_editor_tabs[Number(monaco)]) {
                a_editor_tabs[Number(monaco)].classList.add('selected');
            }

            var o_cm = document.querySelector('#editor .CodeMirror, #editor .cm-editor');
            var o_mo = document.querySelector('#editor .monaco-editor');
            if (o_cm) o_cm.style.display = 'none';
            if (o_mo) o_mo.style.display = 'none';

            var o_target = monaco
                ? (o_mo || document.querySelector(s_selector))
                : (o_cm || document.querySelector(s_selector));
            if (o_target) {
                o_target.style.display = (!monaco && o_target.classList && o_target.classList.contains('cm-editor'))
                    ? ''
                    : 'block';
            }

            if (!monaco && st && st.mCodeEditor) {
                if (st.mCodeEditor.refresh) {
                    st.mCodeEditor.refresh();
                }
                if (st.mCodeEditor.focus) {
                    st.mCodeEditor.focus();
                }
            }

            var o_monaco_editor = this.o_editor_monaco || (o_monaco && o_monaco.o_editor_monaco);
            if (monaco && o_monaco_editor) {
                if (o_monaco_editor.layout) {
                    o_monaco_editor.layout();
                }
                if (o_monaco && typeof o_monaco.refreshInlineWidgets === 'function') {
                    o_monaco.refreshInlineWidgets();
                }
                if (o_monaco_editor.focus) {
                    o_monaco_editor.focus();
                }
            }

            window.localStorage.setItem(
                STATE_STORAGE_KEY, JSON.stringify(
                    {
                        ...JSON.parse(window.localStorage.getItem(STATE_STORAGE_KEY) || '{}'),
                        monaco: this.state.monaco
                    }
                )
            );
        }
    }

    /**
     * Safely retrieves ShaderToy instance.
     *
     * @returns {Object|null}
     */
    function getShaderToy() {
        if (typeof gShaderToy !== 'undefined' && gShaderToy) {
            if (typeof window !== 'undefined' && !window.gShaderToy) {
                window.gShaderToy = gShaderToy;
            }
            return gShaderToy;
        }

        if (typeof window !== 'undefined' && window.gShaderToy) {
            return window.gShaderToy;
        }

        return null;
    }

    /**
     * Safely sets a property on an object, ignoring getter-only TypeErrors.
     *
     * @param {Object} obj
     * @param {string} prop
     * @param {*} val
     */
    function safeSet(obj, prop, val) {
        if (!obj) {
            return;
        }
        try {
            obj[prop] = val;
        } catch (ignore) {}
    }

    /**
     * Gets pass type across legacy and closure-based EffectPass objects.
     *
     * @param {Object} pass
     * @returns {string}
     */
    function getPassType(pass) {
        if (!pass) {
            return '';
        }
        return typeof pass.GetType === 'function' ? pass.GetType() : (pass.mType || '');
    }

    /**
     * Gets pass display name across legacy and closure-based EffectPass objects.
     *
     * @param {Object} pass
     * @returns {string}
     */
    function getPassName(pass) {
        if (!pass) {
            return '';
        }
        return typeof pass.GetName === 'function' ? pass.GetName() : (pass.mName || '');
    }

    /**
     * Gets pass inputs array across legacy and closure-based EffectPass objects.
     *
     * @param {Object} pass
     * @returns {Array}
     */
    function getPassInputs(pass) {
        if (!pass) {
            return [];
        }
        var inputs = typeof pass.GetInputs === 'function' ? pass.GetInputs() : pass.mInputs;
        return Array.isArray(inputs) ? inputs : [];
    }

    /**
     * Checks if ShaderToy is currently paused.
     *
     * @returns {boolean}
     */
    function isShaderPaused() {
        var st = getShaderToy();
        if (!st) {
            return false;
        }

        if (st.mEffect) {
            if (typeof st.mEffect.IsPaused === 'function') {
                return st.mEffect.IsPaused();
            }
            if (typeof st.mEffect.mPaused === 'boolean') {
                return st.mEffect.mPaused;
            }
        }

        if (typeof st.mIsPaused === 'boolean') {
            return st.mIsPaused;
        }

        var pauseBtn = getPauseButtonElement();
        if (pauseBtn && pauseBtn.src) {
            return pauseBtn.src.indexOf('play.png') !== -1;
        }

        return false;
    }

    /**
     * Sets ShaderToy pause state.
     *
     * @param {boolean} paused
     */
    function setShaderPaused(paused) {
        var st = getShaderToy();
        if (!st || typeof st.pauseTime !== 'function') {
            return;
        }

        if (isShaderPaused() !== paused) {
            st.pauseTime();
        }
    }

    /**
     * Provides timebar functionality.
     */
    class Timebar {
        constructor(toyPlug) {
            this.ToyPlug = toyPlug;
            this.loop = window.TimebarLoop;
            this.busy = false;
            this.wasPaused = false;
            this.createElements();
            this.sliderInput.addEventListener(
                'mousedown',
                this.sliderOnMouseDown.bind(this)
            );
            this.sliderInput.addEventListener(
                'mouseup',
                this.sliderOnMouseUp.bind(this)
            );
            this.sliderInput.addEventListener('change', () => {
                if (this.busy) {
                    this.sliderOnMouseUp();
                } else {
                    updateShaderToyTime(this.sliderInput.value);
                }
            });
            window.addEventListener('mouseup', () => {
                if (this.busy) {
                    this.sliderOnMouseUp();
                }
            });
            this.sliderInput.addEventListener('input', () => {
                if (this.busy) {
                    updateShaderToyTime(this.sliderInput.value, false);
                } else {
                    updateShaderToyTime(this.sliderInput.value);
                }
            });
            this.sliderInput.addEventListener('keydown', (e) => {
                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                    e.preventDefault();
                    var frameMs = 1000 / 60;
                    var step = e.shiftKey ? 1000 : frameMs;
                    var delta = e.key === 'ArrowRight' ? step : -step;
                    var current = this.getCurrentTime();
                    var min = parseFloat(this.sliderInput.min) || 0;
                    var max = parseFloat(this.sliderInput.max) || (60 * 1000);
                    var next = Math.max(min, Math.min(max, current + delta));
                    this.sliderInput.value = next;
                    updateShaderToyTime(next);
                }
            });
            this.minValueInput.addEventListener(
                'change',
                this.onChangeMinInput.bind(this)
            );
            this.maxValueInput.addEventListener(
                'change',
                this.onChangeMaxInput.bind(this)
            );

            var addWheelStep = function(input, callback) {
                input.addEventListener('wheel', function(e) {
                    e.preventDefault();
                    var step = e.shiftKey ? 1 : 0.01;
                    var delta = e.deltaY < 0 ? step : -step;
                    var cur = parseFloat(input.value) || 0;
                    var min = parseFloat(input.min) || 0;
                    var next = Math.max(min, cur + delta);
                    if (input.max) {
                        next = Math.min(parseFloat(input.max), next);
                    }
                    input.value = next.toFixed(2);
                    callback();
                }, { passive: false });
            };
            addWheelStep(this.minValueInput, this.onChangeMinInput.bind(this));
            addWheelStep(this.maxValueInput, this.onChangeMaxInput.bind(this));
            this.updateSlider();
            this.controlsExpandTrigger.addEventListener(
                'click',
                this.onControlsExpandTriggerClick.bind(this)
            );
            this.renderSpeedSelector.addEventListener(
                'change',
                this.onChangeRenderSpeedSelector.bind(this)
            );

            this._Paint = (typeof Effect !== 'undefined' && Effect.prototype)
                ? Effect.prototype.Paint
                : null;
            this.setControlsVisibility(this.getControlsVisibilitySavedState());
        }

        getControlsVisibilitySavedState() {
            return JSON.parse(window.localStorage.getItem('controlsExpanded'));
        }

        setControlsVisibility(expand) {
            extensionElements.controlsContainer.classList[
                expand ? 'add' : 'remove'
            ]('expanded');
        }

        onControlsExpandTriggerClick() {
            var isExpanded = this.getControlsVisibilitySavedState();

            this.setControlsVisibility(!isExpanded);

            window.localStorage.setItem('controlsExpanded', !isExpanded);
        }

        /**
         * Creates and appends timebar elements to ShaderToy.
         */
        createElements() {
            this.controlsExpandTrigger = document.createElement('div');
            this.renderSpeedSelectorWrapper = document.createElement('div');
            this.renderSpeedSelectorWrapper.classList.add(
                'ste-renderSpeed-wrapper'
            );
            this.minValueInput = document.createElement('input');
            this.minValueInput.classList.add('ste-min-input');
            this.sliderInput = document.createElement('input');
            this.maxValueInput = document.createElement('input');
            this.maxValueInput.classList.add('ste-max-input');

            {
                this.loopInput = document.createElement('input');
                this.loopInput.setAttribute('type', 'checkbox');
                this.loopInput.classList.add('ste-loop-toggle');
                this.loopInput.setAttribute('title', 'loop');
                this.loopInput.addEventListener('change', (event) => {
                    this.loop = event.target.checked;
                });
            }

            this.controlsExpandTrigger.textContent = 'Toggle controls';
            this.controlsExpandTrigger.classList.add(
                'expand-trigger',
                'formButton',
                'formButton-extension',
                'speed-select'
            );

            let renderSpeedSpan = document.createElement('label');
            renderSpeedSpan.setAttribute('for', 'ste-renderSpeed');
            renderSpeedSpan.textContent = 'Paint calls:';

            this.renderSpeedSelectorWrapper.appendChild(renderSpeedSpan);
            this.renderSpeedSelector = this.renderSpeedSelectorWrapper.appendChild(
                document.createElement('select')
            );
            this.renderSpeedSelector.id = 'ste-renderSpeed';
            this.renderSpeedSelector.classList.add('formButton');

            [ 1, 2, 4, 8, 16, 32, 64 ].forEach((val) => {
                let option = document.createElement('option');
                option.value = val;
                option.textContent = val;
                this.renderSpeedSelector.appendChild(option);
            });

            extensionElements.controlsContainerHeader.appendChild(
                this.controlsExpandTrigger
            );
            extensionElements.controlsContainerHeader.appendChild(
                this.renderSpeedSelectorWrapper
            );

            {
                extensionElements.timeWrapper.appendChild(this.minValueInput);
                extensionElements.timeWrapper.appendChild(this.sliderInput);
                extensionElements.timeWrapper.appendChild(this.maxValueInput);
                extensionElements.timeWrapper.appendChild(this.loopInput);
            }

            this.minValueInput.type = this.maxValueInput.type = 'number';
            this.minValueInput.value = '0.00';
            this.minValueInput.min = 0;
            this.minValueInput.step = '0.01';
            this.maxValueInput.value = '60.00';
            this.maxValueInput.min = 0.01;
            this.maxValueInput.step = '0.01';

            this.sliderInput.type = 'range';
            this.sliderInput.min = 0;
            this.sliderInput.max = 60 * 1000;
            this.sliderInput.value = 0;
            this.sliderInput.step = 'any';

            this.createRenderTimersTrigger();
            this.createColorPickerTrigger();
        }

        createRenderTimersTrigger() {
            let triggerElement = document.createElement('input');

            triggerElement.type = 'checkbox';
            triggerElement.classList.add('ste-render-meters-toggle');

            extensionElements.controlsContainerHeader.appendChild(
                triggerElement
            );

            triggerElement.addEventListener('change', (e) => {
                document.dispatchEvent(
                    new CustomEvent('toyplug:renderTimersVisibility', {
                        detail: {
                            enabled: e.target.checked
                        }
                    })
                );
            });

            document.addEventListener(
                'toyplug:renderTimersVisibility:notAvailable',
                () => {
                    triggerElement.disabled = true;
                    triggerElement.title =
                        'EXT_disjoint_timer_query_webgl2 not found';
                }
            );

            document.addEventListener(
                'toyplug:renderTimersVisibility:updated',
                (e) => {
                    triggerElement.checked = e.detail.enabled;
                }
            );
        }

        createColorPickerTrigger() {
            if (!('EyeDropper' in window)) {
                return;
            }

            let colorPickerButton = document.createElement('button');
            colorPickerButton.type = 'button';
            colorPickerButton.classList.add('ste-color-picker-toggle');
            colorPickerButton.title = 'Pick color from shader canvas (EyeDropper)';

            extensionElements.controlsContainerHeader.appendChild(
                colorPickerButton
            );

            colorPickerButton.addEventListener('click', async () => {
                if (this.isPickingColor) {
                    return;
                }
                this.isPickingColor = true;
                colorPickerButton.classList.add('active');

                try {
                    const eyeDropper = new window.EyeDropper();
                    const result = await eyeDropper.open();
                    if (result && result.sRGBHex) {
                        const hex = result.sRGBHex;
                        const r = parseInt(hex.slice(1, 3), 16);
                        const g = parseInt(hex.slice(3, 5), 16);
                        const b = parseInt(hex.slice(5, 7), 16);
                        const vec3Str = `vec3(${(r / 255).toFixed(3)}, ${(g / 255).toFixed(3)}, ${(b / 255).toFixed(3)})`;

                        if (navigator.clipboard && navigator.clipboard.writeText) {
                            navigator.clipboard.writeText(hex).catch(() => {});
                        }

                        colorPickerButton.title = `Pick color (EyeDropper) - Last: ${hex} / ${vec3Str}`;
                        this.showColorToast(hex, r, g, b, vec3Str);
                    }
                } catch (e) {
                    // Canceled by user (Escape / clicking without selection)
                } finally {
                    this.isPickingColor = false;
                    colorPickerButton.classList.remove('active');
                }
            });
        }

        showColorToast(hex, r, g, b, vec3Str) {
            let existingToast = document.getElementById('ste-color-picker-toast');
            if (existingToast) {
                existingToast.remove();
            }

            let toast = document.createElement('div');
            toast.id = 'ste-color-picker-toast';
            toast.className = 'ste-color-picker-toast';

            let swatch = document.createElement('span');
            swatch.className = 'ste-toast-swatch';
            swatch.style.backgroundColor = hex;

            let textContainer = document.createElement('div');
            textContainer.className = 'ste-toast-text';

            let hexLine = document.createElement('div');
            hexLine.className = 'ste-toast-hex';
            hexLine.innerHTML = `<strong>${hex}</strong> <span class="ste-toast-copied">(copied)</span>`;

            let vec3Btn = document.createElement('button');
            vec3Btn.type = 'button';
            vec3Btn.className = 'ste-toast-vec3-btn';
            vec3Btn.textContent = vec3Str;
            vec3Btn.title = 'Click to copy vec3 to clipboard';
            vec3Btn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(vec3Str).then(() => {
                        vec3Btn.textContent = 'Copied vec3!';
                        setTimeout(() => {
                            if (vec3Btn.parentNode) {
                                vec3Btn.textContent = vec3Str;
                            }
                        }, 1200);
                    });
                }
            });

            textContainer.appendChild(hexLine);
            textContainer.appendChild(vec3Btn);

            toast.appendChild(swatch);
            toast.appendChild(textContainer);

            document.body.appendChild(toast);

            setTimeout(() => {
                toast.classList.add('ste-toast-visible');
            }, 10);

            setTimeout(() => {
                toast.classList.remove('ste-toast-visible');
                setTimeout(() => {
                    if (toast.parentNode) {
                        toast.parentNode.removeChild(toast);
                    }
                }, 300);
            }, 3500);
        }

        onChangeRenderSpeedSelector(e) {
            let speedFactor = parseInt(e.target.value, 10) || 1,
                self = this,
                st = getShaderToy(),
                mE = st && st.mEffect;

            if (mE && typeof mE.RequestAnimationFrame === 'function' && typeof mE.Paint === 'function') {
                if (!mE._steOrigRAF) {
                    mE._steOrigRAF = mE.RequestAnimationFrame;
                }
                mE._stePaintCalls = speedFactor;

                if (speedFactor <= 1) {
                    mE.RequestAnimationFrame = mE._steOrigRAF;
                    mE._steRAFWrapped = false;
                    return;
                }

                if (!mE._steRAFWrapped) {
                    mE._steRAFWrapped = true;
                    const origRAF = mE._steOrigRAF;
                    mE.RequestAnimationFrame = function(cb) {
                        return origRAF.call(this, function wrappedPaintCallsTick() {
                            const prevTf = mE.mTf;
                            const wasPlaying = typeof mE.IsPlaying === 'function'
                                ? mE.IsPlaying()
                                : (typeof mE.IsPaused === 'function' ? !mE.IsPaused() : true);

                            cb();

                            const factor = mE._stePaintCalls || 1;
                            if (factor <= 1 || !wasPlaying) {
                                return;
                            }
                            if (self.ToyPlug && self.ToyPlug.isRecording && self.ToyPlug.isDeterministic) {
                                return;
                            }

                            const curTf = mE.mTf;
                            let dtSec = 1 / 60;
                            if (typeof prevTf === 'number' && prevTf > 0 && typeof curTf === 'number' && curTf > prevTf) {
                                dtSec = Math.max(1 / 240, Math.min((curTf - prevTf) / 1000, 0.5));
                            }
                            const fpsEl = getFramerateElement();
                            const parsedFps = fpsEl ? parseFloat(fpsEl.textContent) : NaN;
                            const fps = (!isNaN(parsedFps) && parsedFps > 0)
                                ? Math.max(1, Math.min(240, parsedFps))
                                : 60;
                            const tSec = (typeof curTf === 'number' ? curTf : 0) / 1000;

                            for (let i = 1; i < factor; i++) {
                                mE.Paint(tSec, dtSec, fps, false);
                            }
                        });
                    };
                }
                return;
            }

            if (mE && typeof mE.Paint === 'function') {
                if (!mE._steOrigPaint) {
                    mE._steOrigPaint = mE.Paint;
                }
                const origPaint = mE._steOrigPaint;
                mE._stePaintCalls = speedFactor;
                mE._steDisablePaintLoop = false;
                mE.Paint = function(...args) {
                    mE._steDisablePaintLoop = true;
                    for (let i = 0; i < speedFactor; i++) {
                        origPaint.apply(this, args);
                    }
                };

                if (speedFactor <= 1) {
                    if (mE._stePaintLoopId) {
                        window.cancelAnimationFrame(mE._stePaintLoopId);
                        mE._stePaintLoopId = null;
                    }
                    return;
                }

                if (!mE._stePaintLoopId && typeof mE.StartRendering === 'function') {
                    const paintCallsLoop = () => {
                        const factor = mE._stePaintCalls || 1;
                        if (factor <= 1) {
                            mE._stePaintLoopId = null;
                            return;
                        }
                        if (mE._steDisablePaintLoop) {
                            mE._stePaintLoopId = null;
                            return;
                        }
                        const isPlaying = typeof mE.IsPaused === 'function' ? !mE.IsPaused() : true;
                        if (isPlaying && !(self.ToyPlug && self.ToyPlug.isRecording && self.ToyPlug.isDeterministic)) {
                            const tSec = self.getCurrentTime() / 1000;
                            const fpsEl = getFramerateElement();
                            const parsedFps = fpsEl ? parseFloat(fpsEl.textContent) : NaN;
                            const fps = (!isNaN(parsedFps) && parsedFps > 0)
                                ? Math.max(1, Math.min(240, parsedFps))
                                : 60;
                            const dtSec = 1 / fps;
                            for (let i = 1; i < factor; i++) {
                                origPaint.call(mE, tSec, dtSec, fps, false);
                            }
                        }
                        mE._stePaintLoopId = window.requestAnimationFrame(paintCallsLoop);
                    };
                    mE._stePaintLoopId = window.requestAnimationFrame(paintCallsLoop);
                }
                return;
            }

            if (typeof Effect !== 'undefined' && Effect.prototype) {
                if (!self._Paint && typeof Effect.prototype.Paint === 'function') {
                    self._Paint = Effect.prototype.Paint;
                }
                if (typeof self._Paint === 'function') {
                    Effect.prototype.Paint = function(...args) {
                        for (let i = 0; i < speedFactor; i++) {
                            self._Paint.apply(this, args);
                        }
                    };
                }
            }
        }

        onChangeMinInput() {
            var minVal = parseFloat(this.minValueInput.value) || 0;
            var maxVal = parseFloat(this.maxValueInput.value) || 60;
            this.maxValueInput.min = minVal + 0.01;
            if (maxVal <= minVal) {
                this.maxValueInput.value = (minVal + 0.01).toFixed(2);
            }
            this.sliderInput.min = minVal * 1000;
        }

        onChangeMaxInput() {
            var minVal = parseFloat(this.minValueInput.value) || 0;
            var maxVal = parseFloat(this.maxValueInput.value) || 60;
            this.minValueInput.max = maxVal - 0.01;
            if (minVal >= maxVal) {
                this.minValueInput.value = Math.max(0, maxVal - 0.01).toFixed(2);
            }
            this.sliderInput.max = maxVal * 1000;
        }

        /**
         * Returns current shader time in ms.
         */
        getCurrentTime() {
            var st = getShaderToy();
            if (!st) {
                return 0;
            }

            var mE = st.mEffect;

            if (mE && typeof mE.mTf === 'number') {
                return mE.mTf;
            }

            if (typeof st.mTf === 'number') {
                return st.mTf;
            }

            if (mE && typeof mE.mTime === 'number') {
                return mE.mTime * 1000;
            }

            var myTimeEl = getTimeElement();
            if (myTimeEl && myTimeEl.textContent) {
                var parsedSec = parseFloat(myTimeEl.textContent);
                if (!isNaN(parsedSec)) {
                    return parsedSec * 1000;
                }
            }

            return 0;
        }

        /**
         * Sets slider to ShaderToy time.
         */
        updateSlider() {
            var outsideLoop = false;
            var st = getShaderToy();

            if (st && !this.busy) {
                var currentTime = this.getCurrentTime();
                this.sliderInput.value = currentTime;

                if (this.loop && currentTime > parseFloat(this.maxValueInput.value) * 1000) {
                    this.sliderInput.value = parseFloat(this.minValueInput.value) * 1000;
                    outsideLoop = true;
                }

                if (this.loop && currentTime < parseFloat(this.minValueInput.value) * 1000) {
                    this.sliderInput.value = parseFloat(this.minValueInput.value) * 1000;
                    outsideLoop = true;
                }

                if (outsideLoop) {
                    updateShaderToyTime(this.sliderInput.value);
                }
            }

            if (this.ToyPlug && this.ToyPlug.isRecording && this.ToyPlug.isDeterministic) {
                setTimeout(this.updateSlider.bind(this), 26);
                return;
            }

            setTimeout(this.updateSlider.bind(this), 26);
        }

        /**
         * Handles click on slider.
         */
        sliderOnMouseDown() {
            var st = getShaderToy();
            if (!st) {
                return false;
            }

            if (!this.busy) {
                this.wasPaused = isShaderPaused();
                this.busy = true;

                if (!this.wasPaused) {
                    setShaderPaused(true);
                }
            }

            this.sliderInput.min = (parseFloat(this.minValueInput.value) || 0) * 1000;
            this.sliderInput.max = (parseFloat(this.maxValueInput.value) || 60) * 1000;

            return false;
        }

        /**
         * Handles release slider click.
         */
        sliderOnMouseUp() {
            if (!this.busy) {
                return;
            }

            var unpause = !this.wasPaused;

            this.busy = false;
            updateShaderToyTime(this.sliderInput.value, unpause);
        }

        /**
         * Handles user changing slider value.
         */
        sliderOnChange() {
            updateShaderToyTime(this.sliderInput.value);
        }
    }

    /**
     * Updates ShaderToy with provided time value.
     */
    function updateShaderToyTime(time, unpause) {
        var st = getShaderToy();
        if (!st) {
            return;
        }

        var value = parseFloat(time);
        if (isNaN(value)) {
            return;
        }

        var mE = st.mEffect;
        var realTime = typeof window.getRealTime === 'function'
            ? window.getRealTime()
            : (window.performance ? window.performance.now() : Date.now());
        var frame = Math.round(value / 1000 * 60);

        if (mE) {
            if (typeof mE.SetTime === 'function') {
                try {
                    mE.SetTime(value / 1000);
                } catch (ignore) {}
            } else {
                safeSet(mE, 'mTOffset', value);
                safeSet(mE, 'mTo', realTime);
                safeSet(mE, 'mTf', value);
                safeSet(mE, 'mFpsTo', realTime);
                safeSet(mE, 'mFpsFrame', frame);
                safeSet(mE, 'mTime', value / 1000);
            }

            safeSet(mE, 'mFrame', frame);
            safeSet(mE, 'mRestarted', true);
            safeSet(mE, 'mForceFrame', true);

            if (mE.mPasses) {
                for (var i = 0; i < mE.mPasses.length; i++) {
                    safeSet(mE.mPasses[i], 'mFrame', frame);
                }
            }

            if (typeof mE.RequestFrame === 'function') {
                try {
                    mE.RequestFrame();
                } catch (ignore) {}
            }
        }

        safeSet(st, 'mTOffset', value);
        safeSet(st, 'mTo', realTime);
        safeSet(st, 'mTf', value);
        safeSet(st, 'mFpsTo', realTime);
        safeSet(st, 'mFpsFrame', frame);
        safeSet(st, 'mRestarted', true);
        safeSet(st, 'mForceFrame', true);

        if (typeof st.Render === 'function') {
            try {
                st.Render(true);
            } catch (ignore) {}
        }

        var myTimeEl = getTimeElement();
        if (myTimeEl) {
            myTimeEl.textContent = (value / 1000).toFixed(2);
        }

        if (typeof unpause === 'boolean') {
            setShaderPaused(!unpause);
        }

        updateInputsTime(value);
    }

    /**
     * Updates ShaderToy inputs and sound pass playback.
     */
    function updateInputsTime(value) {
        var st = getShaderToy();
        if (!st || !st.mEffect || !st.mEffect.mPasses) {
            return;
        }

        var timeInSeconds = value / 1000;

        st.mEffect.mPasses.forEach(function mPass(pass) {
            var passType = getPassType(pass);
            if (passType === 'sound') {
                if (pass.mBuffer) {
                    if (pass.mPlayNode) {
                        try {
                            pass.mPlayNode.stop();
                            pass.mPlayNode.disconnect();
                        } catch (ignore) {}
                        pass.mPlayNode = null;
                    }

                    if (!isShaderPaused() && timeInSeconds < pass.mPlayTime) {
                        try {
                            var audioCtx = pass.mEffect.mAudioContext,
                                newSource = audioCtx.createBufferSource();

                            newSource.buffer = pass.mBuffer;
                            newSource.connect(pass.mGainNode || audioCtx.destination);
                            newSource.start(0, timeInSeconds);

                            pass.mPlayNode = newSource;
                            pass.mPlaying = true;
                        } catch (ignore) {}
                    } else {
                        pass.mPlaying = false;
                    }
                } else if (typeof pass.Pause === 'function' && typeof pass.Resume === 'function') {
                    if (!isShaderPaused() && typeof pass.isSoundOutputPlaying === 'function' && pass.isSoundOutputPlaying()) {
                        try {
                            pass.Pause();
                            pass.Resume(timeInSeconds, false);
                        } catch (ignore) {}
                    }
                }
                return;
            }

            getPassInputs(pass).forEach(function mInput(input) {
                var media = null;

                if (input) {
                    media = input.audio || input.video;

                    if (media) {
                        media.controls = true;
                        media.currentTime = timeInSeconds;
                    }
                }
            });
        });
    }

    /**
     * Adds forking any shader functionality.
     */
    class ShaderDuplicator {
        constructor() {
            this.finishShaderFork();
            this.addButton();
            this.bindButtonEvents();
        }

        /**
         * Loads shader from LocalStorage if there is is stored one.
         */
        finishShaderFork() {
            var storedShader = window.localStorage.getItem(
                    LOCALSTORAGE_SHADER_FORK_KEYNAME
                );

            if (!storedShader) {
                return;
            }

            var st = getShaderToy();
            if (!st) {
                return;
            }

            window.gIsMyShader = true;

            try {
                var parsedShader = JSON.parse(storedShader);
                var applyForkMetadata = function() {
                    window.localStorage.setItem(
                        LOCALSTORAGE_SHADER_FORK_KEYNAME,
                        ''
                    );

                    var info = (parsedShader && parsedShader.info) ? parsedShader.info : null;
                    if (st.mInfo) {
                        st.mInfo.username = 'None';
                        st.mInfo.id = '-1';
                        if (info) {
                            if (typeof info.name === 'string') {
                                st.mInfo.name = info.name;
                            }
                            if (typeof info.description === 'string') {
                                st.mInfo.description = info.description;
                            }
                            if (Array.isArray(info.tags)) {
                                st.mInfo.tags = info.tags.slice();
                            }
                        }
                    }

                    if (info) {
                        var titleEl = getTitleElement();
                        if (titleEl && typeof info.name === 'string') {
                            if ('value' in titleEl) {
                                titleEl.value = info.name;
                            } else {
                                titleEl.textContent = info.name;
                            }
                        }

                        var descEl = getDescriptionElement();
                        if (descEl && typeof info.description === 'string') {
                            if ('value' in descEl) {
                                descEl.value = info.description;
                            } else {
                                descEl.textContent = info.description;
                            }
                        }

                        var tagsEl = getTagsElement();
                        if (tagsEl && Array.isArray(info.tags)) {
                            var tagsText = info.tags.join(', ');
                            if ('value' in tagsEl) {
                                tagsEl.value = tagsText;
                            } else {
                                tagsEl.textContent = tagsText;
                            }
                        }
                    }

                    if (typeof st.SetNeedSave === 'function') {
                        st.SetNeedSave(true);
                    } else {
                        safeSet(st, 'mNeedsSave', true);
                    }

                    if (document.getElementById('published')) {
                        document.getElementById('published').value = '0';
                    }

                    if (
                        window.ToyPlug &&
                        window.ToyPlug.monaco &&
                        typeof window.ToyPlug.monaco.syncActiveDocToMonaco === 'function'
                    ) {
                        window.ToyPlug.monaco.syncActiveDocToMonaco();
                    }

                    if (typeof st.CompileLoaded === 'function') {
                        st.CompileLoaded();
                    } else if (typeof st.SetShaderFromEditor === 'function') {
                        st.SetShaderFromEditor(false, true);
                    }
                };

                var hasNativeILoadShader =
                    typeof window.iLoadShader === 'function' &&
                    !window.iLoadShader.__steShim;

                if (
                    hasNativeILoadShader &&
                    st.mEffect &&
                    typeof st.mEffect.DestroyPass === 'function'
                ) {
                    st.mEffect.mGLContext = null;
                    st.mEffect.DestroyPass(0);

                    setTimeout(function() {
                        while (st.mEffect.mPasses.length) {
                            st.mEffect.DestroyPass(0);
                        }

                        window.iLoadShader([JSON.parse(storedShader)]);
                        applyForkMetadata();
                    }, 50);
                } else if (typeof st.Load === 'function') {
                    var waitAttempts = 0;
                    var runForkLoad = function() {
                        var isReady =
                            st.mEffect &&
                            Array.isArray(st.mEffect.mPasses) &&
                            st.mEffect.mPasses.length > 0 &&
                            (typeof st.mState === 'undefined' || st.mState === 1);
                        if (!isReady && waitAttempts < 100) {
                            waitAttempts++;
                            setTimeout(runForkLoad, 50);
                            return;
                        }

                        var loadRes = st.Load(parsedShader, false);
                        if (loadRes && typeof loadRes.then === 'function') {
                            loadRes.then(applyForkMetadata);
                        } else {
                            applyForkMetadata();
                        }
                    };
                    setTimeout(runForkLoad, 50);
                }
            } catch (ignore) {}
        }

        /**
         * Adds "Fork" button.
         */
        addButton() {
            this.button = document.createElement('div');
            this.button.textContent = 'Fork';
            this.button.classList.add('formButton');
            this.button.classList.add('formButton-extension');
            this.button.classList.add('fork-shader-btn');

            extensionElements.controlsContainerFooter.appendChild(this.button);
        }

        /**
         * Binds "Fork" button event.
         */
        bindButtonEvents() {
            var self = this;

            this.button.addEventListener(
                'click',
                self.onButtonClick.bind(self)
            );
        }

        createBanner(shaderInfo) {
            var banner =
                '// Fork of ' +
                '"' +
                shaderInfo.name +
                '" by ' +
                shaderInfo.username +
                '. https://shadertoy.com/view/' +
                shaderInfo.id +
                '\n// ' +
                new Date()
                    .toISOString()
                    .replace('T', ' ')
                    .replace(/(\..*)/g, '') +
                '\n\n';
            return banner;
        }

        /**
         * Handles button's "click" event.
         * Stores shader in localStorage and redirect to "new shader" page.
         */
        onButtonClick() {
            var st = getShaderToy();
            if (!st) {
                return;
            }
            if (
                st.mNeedsSave &&
                !window.confirm(
                    'This shader has unsaved changes. Forking now may cause you to lose edits in the current draft.\n\nSave first, or use "Save as new draft" instead of Fork. Continue anyway?'
                )
            ) {
                return;
            }

            var shaderData = st.Save(),
                banner = this.createBanner(shaderData.info);

            shaderData.renderpass.forEach(function(pass) {
                if (pass.name === 'Image') {
                    pass.code = banner + pass.code;
                }
            });

            window.localStorage.setItem(
                LOCALSTORAGE_SHADER_FORK_KEYNAME,
                JSON.stringify(shaderData)
            );
            st.mNeedsSave = false;
            window.location.href = 'https://www.shadertoy.com/new';
        }
    }

    /**
     * Mouse uniform sliders.
     */
    class MouseUniforms {
        constructor() {
            this.config = [
                { gS: 'PosX', vPart: 'x', size: 'width' },
                { gS: 'PosY', vPart: 'y', size: 'height' },
                { gS: 'OriX', vPart: 'z', size: 'width' },
                { gS: 'OriY', vPart: 'w', size: 'height' }
            ];

            this.addSliders();
            this.onResize();

            window.addEventListener('resize', this.onResize.bind(this));
        }

        /**
         * Adds sliders to page.
         */
        addSliders() {
            this.sliders = this.config.map(function createSlider(obj) {
                var slider = document.createElement('input'),
                    valueElement = document.createElement('span');
                slider.type = 'range';
                slider.min = 0;
                slider.value = 0;
                slider.setAttribute('data-axis', obj.gS);
                slider.setAttribute('data-vpart', obj.vPart);
                slider.setAttribute('data-size', obj.size);
                valueElement.textContent = obj.vPart + ': 0';
                extensionElements.mouseSlidersWrapper.appendChild(slider);
                extensionElements.mouseSlidersWrapper.appendChild(valueElement);
                slider.addEventListener(
                    'input',
                    this.onSliderChange.bind(this)
                );
                slider.addEventListener('blur', this.onSliderBlur);
                return slider;
            }, this);
        }

        /**
         * Resets mouse left button status.
         */
        onSliderBlur() {
            var st = getShaderToy();
            if (st) {
                st.mMouseIsDown = false;
            }
        }

        /**
         * Updates shaderToy mouse uniforms.
         * Waits 20ms to reset mouse button status.
         */
        onSliderChange(e) {
            var slider = e.target,
                axis = slider.getAttribute('data-axis'),
                vPart = slider.getAttribute('data-vPart'),
                value = slider.value,
                st = getShaderToy();

            slider.nextSibling.textContent = vPart + ': ' + value;
            if (st) {
                safeSet(st, 'mMouse' + axis, value);
                safeSet(st, 'mForceFrame', true);

                if (e && e.type === 'input' && st.mEffect) {
                    var posX = Number(this.sliders[0] ? this.sliders[0].value : 0);
                    var posY = Number(this.sliders[1] ? this.sliders[1].value : 0);
                    var oriX = Number(this.sliders[2] ? this.sliders[2].value : 0);
                    var oriY = Number(this.sliders[3] ? this.sliders[3].value : 0);

                    safeSet(st.mEffect, 'mMouse' + axis, Number(value));
                    safeSet(st.mEffect, 'mForceFrame', true);

                    if (typeof st.mEffect.SetMouse === 'function') {
                        try {
                            st.mEffect.SetMouse(posX, posY, oriX, oriY);
                        } catch (ignore) {}
                    }
                    if (typeof st.mEffect.RequestFrame === 'function') {
                        try {
                            st.mEffect.RequestFrame();
                        } catch (ignore) {}
                    }
                }
            }
            setTimeout(this.onSliderBlur, 20);
        }

        /**
         * Updates sliders range on window resize.
         */
        onResize() {
            var canvas = getCanvasElement();
            if (!canvas) {
                return;
            }
            var sizes = canvas.getBoundingClientRect();

            this.sliders.forEach(function(slider) {
                slider.max = sizes[slider.getAttribute('data-size')];
                this.onSliderChange({ target: slider });
            }, this);
        }
    }

    /**
     * Class to wrap http/https url into HTML <a> tags.
     */
    class AnchorsMaker {
        constructor() {
            this.NOT_ANCHOR_URL_REGEXP = /((http?|https?):\/\/[^"<\s]+)(?![^<>]*>|[^"]*?<\/a)/g;
            this.init();
        }

        /**
         * Initializes instance.
         * Runs replacing for shaderToy elements.
         */
        init() {
            try {
                this.makeCommentsLinks();
                this.makeDescriptionLinks();
            } catch (ignore) {}
        }

        /**
         * Wraps all http/https urls in element content into HTML <a> tags.
         *
         * @param {element} Element to replace urls in.
         */
        _makeLink(element) {
            element.innerHTML = element.innerHTML.replace(
                this.NOT_ANCHOR_URL_REGEXP,
                '<a class="ext-link" target="_blank" class="regular" href="$1">$1</a>'
            );
            let links = Array.from(element.querySelectorAll('[href].ext-link'));
            // remove non alphanumeric at the end.
            links.forEach((link) => {
                let href = link
                    .getAttribute('href')
                    .replace(/[^a-zA-Z0-9 :]$/, ' ');
                link.setAttribute('href', href);
                link.textContent = href;
            });
        }

        /**
         * Waits to description load.
         * Replaces urls if loaded.
         */
        makeDescriptionLinks() {
            var descriptionElement = getDescriptionElement();

            if (!descriptionElement || descriptionElement.tagName === 'TEXTAREA') {
                return;
            }

            if (descriptionElement.textContent) {
                this._makeLink(descriptionElement);
            } else {
                setTimeout(this.makeDescriptionLinks.bind(this), 200, this);
            }
        }

        /**
         * Waits for comments load.
         * Replaces urls if loaded.
         */
        makeCommentsLinks() {
            var SELECTOR = '#myComments .commentContent',
                commentsContents = document.querySelectorAll(SELECTOR);

            if (commentsContents.length) {
                Array.prototype.slice.apply(commentsContents).forEach(
                    function(commentContentElement) {
                        this._makeLink(commentContentElement);
                    }.bind(this)
                );
            } else {
                setTimeout(this.makeCommentsLinks.bind(this), 200, this);
            }
        }
    }

    class ShaderStaticPreview {
        constructor() {
            this.addButton();
            this.addPreviewImage();
        }

        addPreviewImage() {
            this.previewImage = document.createElement('img');
            this.previewImage.classList.add('toyplug-preview');
            this.previewImage.setAttribute(
                'src',
                SHADER_PREVIEW_LOCATION + window.gShaderID + '.jpg'
            );

            document.body.appendChild(this.previewImage);
        }

        addButton() {
            this.button = document.createElement('div');
            this.button.style.backgroundImage =
                'url(' + SHADER_PREVIEW_LOCATION + window.gShaderID + '.jpg)';
            this.button.classList.add(
                'formButton',
                'formButton-extension',
                'formButton-preview-button'
            );
            this.button.setAttribute('title', 'Show generated preview');
            this.button.addEventListener(
                'click',
                this.onButtonClick.bind(this)
            );

            extensionElements.controlsContainerFooter.appendChild(this.button);
        }

        onButtonClick(event) {
            this.previewImage.classList.toggle('visible');

            window.addEventListener('click', this.hidePreview.bind(this));
            event.stopPropagation();
        }

        hidePreview() {
            this.previewImage.classList.remove('visible');

            window.removeEventListener('click', this.hidePreview);
        }
    }

    class RenderMeters {
        setUpInstanceVariables() {
            const st = getShaderToy();
            if (!st || !st.mCanvas) {
                return;
            }
            this.gl = st.mCanvas.getContext('webgl2');
            this.ext = this.gl instanceof WebGL2RenderingContext && this.gl.getExtension('EXT_disjoint_timer_query_webgl2');

            if (!this.ext) {
                return;
            }

            this.NUM_QUERIES = 16;
            this.TIMERS_VISIBILITY_KEY = 'timersVisibility';

            this.mTimingSupport = {
                createQuery: () => this.gl.createQuery(),
                deleteQuery: query => this.gl.deleteQuery(query),
                beginQuery: query => this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, query),
                endQuery: () => this.gl.endQuery(this.ext.TIME_ELAPSED_EXT),
                isAvailable: query => this.gl.getQueryParameter(query, this.gl.QUERY_RESULT_AVAILABLE),
                isDisjoint: () => this.gl.getParameter(this.ext.GPU_DISJOINT_EXT),
                getResult: query => this.gl.getQueryParameter(query, this.gl.QUERY_RESULT)
            };

            this.interval = null;
            this.renderTimersVisible = false;
        }

        constructor() {
            this.setUpInstanceVariables();

            if (this.ext) {
                console.info('Found EXT_disjoint_timer_query_webgl2 extension');

                this.replaceShaderToyPaint();
                this.replaceShaderToyCreate();
            } else {
                console.warn('EXT_disjoint_timer_query_webgl2 extension not available');

                document.dispatchEvent(
                    new CustomEvent('toyplug:renderTimersVisibility:notAvailable', {
                        detail: {}
                    })
                );
                return;
            }

            extensionElements.renderMetersContainer = document.createElement('div');
            extensionElements.renderMetersContainer.classList.add('ste-rendering-meters');

            var playerEl = shaderToyElements.shaderPlayer || getPlayerElement();
            if (playerEl) {
                playerEl.appendChild(extensionElements.renderMetersContainer);
            }

            document.addEventListener('toyplug:renderTimersVisibility', e => {
                this.setState(e.detail.enabled);
            });

            this.restoreState();
        }

        restoreState() {
            const saved = window.localStorage.getItem(this.TIMERS_VISIBILITY_KEY);

            if (saved != undefined) {
                this.setState(JSON.parse(saved));
            } else {
                this.setState(false);
            }
        }

        setState(newState) {
            if (this.interval) {
                clearInterval(this.interval);
                this.interval = null;
            }

            if (newState) {
                this.wrapExistingPasses();
                this.setTimer();
            }

            window.localStorage.setItem(this.TIMERS_VISIBILITY_KEY, JSON.stringify(newState));

            this.renderTimersVisible = newState;
            this.updateElementVisibility();

            document.dispatchEvent(
                new CustomEvent('toyplug:renderTimersVisibility:updated', {
                    detail: {
                        enabled: newState
                    }
                })
            );
        }

        initPass(pass) {
            const self = this;
            const passType = getPassType(pass);

            if (self.mTimingSupport && passType !== 'common' && passType !== 'sound' && !pass.mTiming) {
                pass.mTiming = {
                    query: Array.from({ length: self.NUM_QUERIES }, () => self.mTimingSupport.createQuery()),
                    cursor: 0,
                    wait: self.NUM_QUERIES,
                    accumTime: 0,
                    accumSamples: 0
                };
            }

            pass.ste = true;
        }

        measurePassPaint(pass, origPaint, args) {
            if (!pass.mTiming && !pass.ste) {
                this.initPass(pass);
            }

            const timing = pass.mTiming;
            if (timing) {
                this.mTimingSupport.beginQuery(timing.query[timing.cursor]);
            }

            try {
                return origPaint.apply(pass, args);
            } finally {
                if (timing) {
                    this.mTimingSupport.endQuery();
                    timing.cursor = (timing.cursor + 1) % timing.query.length;

                    if (timing.wait > 0) {
                        --timing.wait;
                    } else {
                        let prev = timing.cursor;
                        let available = this.mTimingSupport.isAvailable(timing.query[prev]);
                        let disjoint = this.mTimingSupport.isDisjoint();

                        if (available && !disjoint) {
                            let elapsed = this.mTimingSupport.getResult(timing.query[prev]);
                            timing.accumTime += elapsed * 1e-6;
                            timing.accumSamples++;
                        }
                    }
                }
            }
        }

        wrapPass(pass) {
            if (!pass) {
                return;
            }

            if (!pass.ste) {
                this.initPass(pass);
            }

            if (typeof pass.Paint === 'function' && !pass.Paint.__steWrapped) {
                const self = this;
                const origPaint = pass.Paint;
                const wrappedPaint = function(...args) {
                    return self.measurePassPaint(this, origPaint, args);
                };
                wrappedPaint.__steWrapped = true;
                pass.Paint = wrappedPaint;
            }
        }

        wrapExistingPasses() {
            const st = getShaderToy();
            if (st && st.mEffect && Array.isArray(st.mEffect.mPasses)) {
                st.mEffect.mPasses.forEach(pass => {
                    this.wrapPass(pass);
                });
            }
        }

        replaceShaderToyPaint() {
            const self = this;

            if (typeof EffectPass !== 'undefined' && EffectPass.prototype && typeof EffectPass.prototype.Paint === 'function' && !EffectPass.prototype.Paint.__steWrapped) {
                let oldEffectPassPaint = EffectPass.prototype.Paint;
                let wrappedProtoPaint = function(...args) {
                    return self.measurePassPaint(this, oldEffectPassPaint, args);
                };
                wrappedProtoPaint.__steWrapped = true;
                EffectPass.prototype.Paint = wrappedProtoPaint;
            }

            this.wrapExistingPasses();

            const st = getShaderToy();
            if (st && st.mEffect) {
                if (typeof st.mEffect.AddPass === 'function' && !st.mEffect.AddPass.__steWrapped) {
                    const origAddPass = st.mEffect.AddPass;
                    const wrappedAddPass = function(...args) {
                        const result = origAddPass.apply(this, args);
                        self.wrapExistingPasses();
                        return result;
                    };
                    wrappedAddPass.__steWrapped = true;
                    st.mEffect.AddPass = wrappedAddPass;
                }

                if (typeof st.mEffect.Load === 'function' && !st.mEffect.Load.__steWrapped) {
                    const origLoad = st.mEffect.Load;
                    const wrappedLoad = function(...args) {
                        const result = origLoad.apply(this, args);
                        self.wrapExistingPasses();
                        if (result && typeof result.then === 'function') {
                            return result.then(res => {
                                self.wrapExistingPasses();
                                return res;
                            });
                        }
                        return result;
                    };
                    wrappedLoad.__steWrapped = true;
                    st.mEffect.Load = wrappedLoad;
                }
            }
        }

        replaceShaderToyCreate() {
            if (typeof EffectPass === 'undefined' || !EffectPass.prototype || typeof EffectPass.prototype.Create !== 'function' || EffectPass.prototype.Create.__steWrapped) {
                return;
            }

            const self = this;
            let oldEffectPassCreate = EffectPass.prototype.Create;

            let wrappedCreate = function(...args) {
                let result = oldEffectPassCreate.apply(this, args);

                self.initPass.call(self, this);

                return result;
            };
            wrappedCreate.__steWrapped = true;
            EffectPass.prototype.Create = wrappedCreate;
        }

        updateElementVisibility() {
            extensionElements.renderMetersContainer.style.display = this.renderTimersVisible ? 'block' : 'none';
        }

        setTimer() {
            if (this.interval) {
                clearInterval(this.interval);
                this.interval = null;
            }

            this.interval = setInterval(() => {
                const st = getShaderToy();
                if (!st || !st.mEffect || !st.mEffect.mPasses) {
                    return;
                }

                let numPasses = 0;
                const passData = [];

                for (let pass of st.mEffect.mPasses) {
                    if (!pass.ste || (typeof pass.Paint === 'function' && !pass.Paint.__steWrapped)) {
                        this.wrapPass(pass);
                    }

                    let timing = pass.mTiming;

                    if (!timing) {
                        continue;
                    }

                    if (timing.accumSamples) {
                        timing.average = timing.accumTime / timing.accumSamples;
                        timing.accumTime = 0;
                        timing.accumSamples = 0;
                    }

                    if (timing.average === undefined) {
                        continue;
                    }

                    passData[numPasses++] = {
                        avgRenderTime: timing.average.toFixed(2),
                        name: getPassName(pass) || 'Pass',
                        compilationTime: typeof pass.GetCompilationTime === 'function' ? pass.GetCompilationTime() : pass.mCompilationTime
                    };
                }

                let fastest;
                let slowest;

                if (numPasses > 1) {
                    let sortedByTime = [...passData].sort((p1, p2) => parseFloat(p1.avgRenderTime) - parseFloat(p2.avgRenderTime));
                    fastest = sortedByTime[0].avgRenderTime;
                    slowest = sortedByTime[sortedByTime.length - 1].avgRenderTime;

                    passData.sort((p1, p2) => (p1.name || '').localeCompare(p2.name || ''));
                }

                while (extensionElements.renderMetersContainer.lastChild) {
                    extensionElements.renderMetersContainer.lastChild.remove();
                }

                let frag = document.createDocumentFragment();

                passData.forEach(pass => {
                    let l = document.createElement('p');
                    l.textContent = `${pass.name}: ${pass.avgRenderTime}ms`;

                    if (numPasses > 1 && fastest !== slowest) {
                        if (pass.avgRenderTime === slowest) {
                            l.classList.add('slowest');
                        } else if (pass.avgRenderTime === fastest) {
                            l.classList.add('fastest');
                        }
                    }

                    frag.appendChild(l);
                });

                extensionElements.renderMetersContainer.append(frag);
            }, 100);
        }
    }

    if (window.ToyPlug && !(window.ToyPlug instanceof ToyPlug)) {
        var existingToyPlugProps = window.ToyPlug;
        window.ToyPlug = new ToyPlug();
        Object.assign(window.ToyPlug, existingToyPlugProps);
    } else if (!window.ToyPlug) {
        window.ToyPlug = new ToyPlug();
    }
})(document, window);
