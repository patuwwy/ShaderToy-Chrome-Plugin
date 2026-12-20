const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const appDir = path.resolve(__dirname, '../app');

const scripts = {
    preload: fs.readFileSync(path.join(appDir, 'shadertoy-preload.js'), 'utf8'),
    sanitize: fs.readFileSync(path.join(appDir, 'scripts/node-sanitize-filename.js'), 'utf8'),
    jszip: fs.readFileSync(path.join(appDir, 'scripts/jszip-3.1.5.js'), 'utf8'),
    plugin: fs.readFileSync(path.join(appDir, 'shadertoy-plugin.js'), 'utf8'),
    common: fs.readFileSync(path.join(appDir, 'shadertoy-plugin-common.js'), 'utf8'),
    parameters: fs.readFileSync(path.join(appDir, 'add-ons/shadertoy-plugin-parameters.js'), 'utf8'),
    bbcode: fs.readFileSync(path.join(appDir, 'add-ons/shadertoy-plugin-bbcode.js'), 'utf8'),
    monaco: fs.readFileSync(path.join(appDir, 'add-ons/shadertoy-plugin-monaco.js'), 'utf8'),
    styleCss: fs.readFileSync(path.join(appDir, 'style.css'), 'utf8')
};

function buildModernShadertoyHtml(options) {
    const theme = (options && options.theme) || 'dark';
    const isNew = Boolean(options && options.isNew);
    const isEditable = Boolean(options && options.isEditable);
    const shaderId = isNew ? '-1' : 'Nclczj';

    return `<!DOCTYPE html>
<html lang="en" data-theme="${theme}">
<head>
    <meta charset="utf-8">
    <title>Shadertoy Modern DOM Harness</title>
    <style>
        #sPlayer+div {
            user-select: text;
        }
        #sPlayer+div .inputForm,
        #sPlayer+div input,
        #sPlayer+div textarea,
        #sPlayer+div select {
            min-width: 0;
            max-width: 100%;
            padding: 4px 8px;
        }
        #sPlayer+div > div:has(#published) {
            text-align: left;
        }
    </style>
    <link rel="stylesheet" href="/ste/style.css">
    <script src="/ste/shadertoy-preload.js"></script>
</head>
<body>
    <div id="header">
        <div id="headerBlock2">
            <a href="/browse">Browse</a>
        </div>
    </div>
    <div id="content">
        <div class="container">
            <div class="blockPlayer">
                <div id="sPlayer">
                    <canvas id="sViewport" class="playerCanvas" width="800" height="450" tabindex="0"></canvas>
                    <div class="playerOverlay"></div>
                    <div id="sPlayerBar" class="sPlayerBar">
                        <img id="sReset" class="uiButton" src="/img/themes/${theme}/reset.png" alt="Reset">
                        <img id="sPause" class="uiButton" src="/img/themes/${theme}/pause.png" alt="Pause">
                        <div id="sTime">1.25</div>
                        <div id="sFramerate">60.0 fps</div>
                        <div id="sResolution">800 x 450</div>
                    </div>
                </div>
                <div>
                    ${(isNew || isEditable) ? `
                    <input id="sTitle" type="text" value="${isNew ? 'New Shader Title' : 'Kelvin Rings'}">
                    <input id="sTags" type="text" value="raymarching, glsl">
                    <textarea id="sDescription">Draft description</textarea>
                    ` : `
                    <div class="sInfoHeader">
                        <div><div id="sTitle">Kelvin Rings</div></div>
                        <div class="sInfoActions">
                            <img id="sFork" class="uiButton" alt="Fork">
                            <img id="shaderLike" class="uiButton" alt="Like">
                        </div>
                    </div>
                    <div class="sInfoMain">
                        <div class="shaderCreatedMeta"><span id="shaderAuthorName"><a class="user" href="/user/alexleo">alexleo</a></span></div>
                        <span id="shaderStatsViewed">Views: 220</span>
                        <div id="sTags">kelvinrings</div>
                        <div id="sDescription">Check https://example.com/kelvin for details.</div>
                    </div>
                    `}
                    <div>
                        <select id="published">
                            <option value="0">Private</option>
                            <option value="1">Unlisted</option>
                            <option value="3" selected>Public</option>
                        </select>
                        <input id="saveButton" type="button" value="Save">
                    </div>
                </div>
            </div>

            <div class="blockEditor">
                <div id="passManager">
                    <div id="tab0" class="tab selected"><img src="/img/image.png"><label>Image</label></div>
                    <div id="tab1" class="tab"><img src="/img/common.png"><label>Common</label></div>
                </div>
                <details id="editorHeader"><summary>Shader Inputs</summary></details>
                <div id="editor">
                    <div class="cm-editor"><div class="cm-content">void mainImage(out vec4 c, in vec2 u){c=vec4(1);}</div></div>
                </div>
                <div>
                    <img id="sCompile" class="uiButton" alt="Compile">
                    <a id="analyzeButton">Compiled in 0.1 secs</a>
                </div>
            </div>

            <div class="blockComments">
                <textarea id="sCommentText" placeholder="Your comment..."></textarea>
                <div id="myComments">
                    <div class="commentContent">Nice shader! See https://shadertoy.com</div>
                </div>
            </div>
        </div>
    </div>

    <script>
        (function bootstrapModernShadertoy() {
            var canvas = document.getElementById('sViewport');
            var gl = null;
            try {
                gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
            } catch (ignore) {}

            var paused = false;
            var timeSec = 1.25;
            var commonCode = [
                '/* shadertoy-plugin parameters',
                '{',
                '    "canvas": { "width": 640, "height": 360 }',
                '}',
                '*/'
            ].join('\\n');

            function ShaderToy(parentEl, editorEl) {
                this.mCanvas = canvas;
                this.mInfo = {
                    id: '${shaderId}',
                    name: 'Kelvin Rings',
                    username: 'alexleo',
                    description: 'Check https://example.com/kelvin for details.',
                    tags: ['kelvinrings']
                };
                this.mActiveDoc = 0;
                this.mNeedsSave = false;
                this.mState = 1;
                this.mPass = [
                    {
                        mDirty: false,
                        mState: {
                            doc: {
                                toString: function() {
                                    return 'void mainImage(out vec4 c, in vec2 u){c=vec4(1);}';
                                }
                            }
                        }
                    },
                    {
                        mDirty: false,
                        mState: {
                            doc: {
                                toString: function() {
                                    return commonCode;
                                }
                            }
                        }
                    }
                ];
                this.mEffect = {
                    mCanvas: canvas,
                    mGLContext: gl || { canvas: canvas },
                    mXres: 800,
                    mYres: 450,
                    mPasses: [
                        {
                            GetType: function() { return 'image'; },
                            GetName: function() { return 'Image'; },
                            GetInputs: function() { return []; },
                            Paint: function() {}
                        },
                        {
                            GetType: function() { return 'common'; },
                            GetName: function() { return 'Common'; },
                            GetInputs: function() { return []; }
                        }
                    ],
                    IsPaused: function() { return paused; },
                    SetTime: function(sec) { timeSec = sec; },
                    SetMouse: function(x, y, z, w) {
                        this._lastMouse = { posX: x, posY: y, oriX: z, oriY: w };
                    },
                    RequestFrame: function() {},
                    ResizeBuffers: function(w, h) {
                        this.mXres = w;
                        this.mYres = h;
                    },
                    GetTime: function() { return timeSec; }
                };
            }

            ShaderToy.prototype.pauseTime = function() {
                paused = !paused;
                var pauseImg = document.getElementById('sPause');
                if (pauseImg) {
                    pauseImg.src = '/img/themes/${theme}/' + (paused ? 'play.png' : 'pause.png');
                }
            };
            ShaderToy.prototype.resetTime = function() { timeSec = 0; };
            ShaderToy.prototype.Save = function() {
                return {
                    info: Object.assign({}, this.mInfo),
                    renderpass: [{ name: 'Image', type: 'image', code: 'void mainImage(out vec4 c, in vec2 u){c=vec4(1);}' }]
                };
            };
            ShaderToy.prototype.iSetResolution = function(w, h) {
                this._lastResolution = { w: w, h: h };
            };
            ShaderToy.prototype.ChangePass = function(id) {
                this.mActiveDoc = id;
            };
            ShaderToy.prototype.SetShaderFromEditor = function(_force, _fromScript, callback) {
                if (typeof callback === 'function') {
                    callback(true);
                }
            };
            ShaderToy.prototype.initCaptureUI = function() {};

            if (typeof window.initWatchCapture === 'function') {
                window.initWatchCapture(ShaderToy);
            }

            var st = new ShaderToy();
            st.initCaptureUI();

            // Minimal Monaco mock so shadertoy-plugin-monaco.js initializes cleanly offline
            window.require = function(_deps, cb) {
                if (typeof cb === 'function') {
                    cb();
                }
            };
            window.require.config = function() {};
            window.monaco = {
                KeyMod: { CtrlCmd: 2048, Alt: 512, Shift: 1024 },
                KeyCode: { KeyS: 49, Enter: 3, LeftArrow: 15, RightArrow: 17 },
                languages: {
                    register: function() {},
                    setMonarchTokensProvider: function() {},
                    setLanguageConfiguration: function() {},
                    registerCompletionItemProvider: function() {},
                    registerHoverProvider: function() {},
                    registerSignatureHelpProvider: function() {}
                },
                editor: {
                    defineTheme: function() {},
                    setTheme: function() {},
                    createModel: function(val) {
                        var v = val || '';
                        return {
                            getValue: function() { return v; },
                            setValue: function(nv) { v = nv; },
                            onDidChangeContent: function() { return { dispose: function() {} }; }
                        };
                    },
                    create: function(el, opts) {
                        var node = document.createElement('div');
                        node.className = 'monaco-editor';
                        node.style.display = 'none';
                        el.appendChild(node);
                        var model = opts && opts.model ? opts.model : null;
                        return {
                            getModel: function() { return model; },
                            setModel: function(m) { model = m; },
                            saveViewState: function() { return {}; },
                            restoreViewState: function() {},
                            layout: function() {},
                            focus: function() {},
                            addCommand: function() {},
                            addAction: function() {},
                            onDidChangeModelContent: function() { return { dispose: function() {} }; },
                            updateOptions: function() {}
                        };
                    }
                }
            };
        })();
    </script>
    <script src="/ste/node-sanitize-filename.js"></script>
    <script src="/ste/jszip-3.1.5.js"></script>
    <script src="/ste/shadertoy-plugin.js"></script>
    <script src="/ste/shadertoy-plugin-common.js"></script>
    <script src="/ste/shadertoy-plugin-parameters.js"></script>
    <script src="/ste/shadertoy-plugin-bbcode.js"></script>
    <script src="/ste/shadertoy-plugin-monaco.js"></script>
</body>
</html>`;
}

async function setupModernRoute(page, options) {
    const html = buildModernShadertoyHtml(options);

    await page.route('https://www.shadertoy.com/**', async route => {
        const url = new URL(route.request().url());
        const pathname = url.pathname;

        if (pathname === '/view/Nclczj' || pathname === '/new') {
            return route.fulfill({ status: 200, contentType: 'text/html', body: html });
        }
        if (pathname === '/ste/style.css') {
            return route.fulfill({ status: 200, contentType: 'text/css', body: scripts.styleCss });
        }
        if (pathname === '/ste/shadertoy-preload.js') {
            return route.fulfill({ status: 200, contentType: 'application/javascript', body: scripts.preload });
        }
        if (pathname === '/ste/node-sanitize-filename.js') {
            return route.fulfill({ status: 200, contentType: 'application/javascript', body: scripts.sanitize });
        }
        if (pathname === '/ste/jszip-3.1.5.js') {
            return route.fulfill({ status: 200, contentType: 'application/javascript', body: scripts.jszip });
        }
        if (pathname === '/ste/shadertoy-plugin.js') {
            return route.fulfill({ status: 200, contentType: 'application/javascript', body: scripts.plugin });
        }
        if (pathname === '/ste/shadertoy-plugin-common.js') {
            return route.fulfill({ status: 200, contentType: 'application/javascript', body: scripts.common });
        }
        if (pathname === '/ste/shadertoy-plugin-parameters.js') {
            return route.fulfill({ status: 200, contentType: 'application/javascript', body: scripts.parameters });
        }
        if (pathname === '/ste/shadertoy-plugin-bbcode.js') {
            return route.fulfill({ status: 200, contentType: 'application/javascript', body: scripts.bbcode });
        }
        if (pathname === '/ste/shadertoy-plugin-monaco.js') {
            return route.fulfill({ status: 200, contentType: 'application/javascript', body: scripts.monaco });
        }

        return route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
    });
}

test.describe('Modern Shadertoy DOM Refactor Compatibility Tests', () => {
    test('loads all extension modules on modern /view/* DOM with zero errors and preserves #sPlayer + div CSS', async({ page }) => {
        const pageErrors = [];
        const consoleErrors = [];
        page.on('pageerror', err => pageErrors.push(err.message));
        page.on('console', msg => {
            if (msg.type() === 'error') {
                consoleErrors.push(msg.text());
            }
        });

        await setupModernRoute(page, { theme: 'classic', isNew: false });
        await page.goto('https://www.shadertoy.com/view/Nclczj', { waitUntil: 'domcontentloaded' });

        await page.waitForFunction(() => {
            return Boolean(
                window.gShaderToy &&
                window.ToyPlug &&
                window.ToyPlug.editPage &&
                document.querySelector('.toyplug-controls-container')
            );
        });

        expect(pageErrors).toEqual([]);
        expect(consoleErrors).toEqual([]);

        // 1. Controls container must be prepended inside #sPlayer + div so #sPlayer + div still matches shader info
        const domPlacement = await page.evaluate(() => {
            var infoDiv = document.querySelector('#sPlayer + div');
            var controls = document.querySelector('.toyplug-controls-container');
            var publishRow = document.querySelector('#sPlayer + div > div:has(#published)');
            return {
                hasInfoDiv: Boolean(infoDiv),
                isFirstChildOfInfoDiv: Boolean(infoDiv && controls && infoDiv.firstElementChild === controls),
                hasPublishRowMatch: Boolean(publishRow),
                detectedTheme: window.gThemeName,
                bodyHasClassic: document.body.classList.contains('ste-classic'),
                canvasId: window.ToyPlug.editPage.c && window.ToyPlug.editPage.c.id
            };
        });

        expect(domPlacement.hasInfoDiv).toBe(true);
        expect(domPlacement.isFirstChildOfInfoDiv).toBe(true);
        expect(domPlacement.hasPublishRowMatch).toBe(true);
        expect(domPlacement.detectedTheme).toBe('classic');
        expect(domPlacement.bodyHasClassic).toBe(true);
        expect(domPlacement.canvasId).toBe('sViewport');

        // 2. All footer controls must be mounted
        const footer = page.locator('.ste-footer');
        await expect(footer.getByText('Fork')).toBeAttached();
        await expect(footer.getByText('Export', { exact: true })).toBeAttached();
        await expect(footer.getByText('Export ZIP')).toBeAttached();
        await expect(footer.getByText('Import')).toBeAttached();
        await expect(footer.getByText('Save as new draft')).toBeAttached();
        await expect(footer.locator('.ste-record-btn')).toBeAttached();

        // 3. Verify render mode, mouse uniforms, timebar, pause detection, and AnchorsMaker on new IDs
        const runtimeChecks = await page.evaluate(() => {
            var ep = window.ToyPlug.editPage;
            ep.setRenderMode('pixelated');
            var renderingMode = document.getElementById('sViewport').style.imageRendering;

            var timeVal = ep.timebar.getCurrentTime();
            ep.increaseTimePosition(1000);
            var sTimeAfter = document.getElementById('sTime').textContent;

            window.gShaderToy.pauseTime();
            var pauseSrc = document.getElementById('sPause').src;

            var mouseMaxX = Number(ep.mouseUniforms.sliders[0].max);
            return {
                renderingMode: renderingMode,
                timeVal: timeVal,
                sTimeAfter: sTimeAfter,
                pauseSrc: pauseSrc,
                mouseMaxX: mouseMaxX
            };
        });

        expect(runtimeChecks.renderingMode).toBe('pixelated');
        expect(runtimeChecks.sTimeAfter).toBe('2.25');
        expect(runtimeChecks.pauseSrc).toContain('play.png');
        expect(runtimeChecks.mouseMaxX).toBeGreaterThan(0);

        // AnchorsMaker converts links inside #sDescription
        await expect(page.locator('#sDescription a.ext-link')).toHaveAttribute('href', 'https://example.com/kelvin');

        // 4. RecentShaders reads input#sTitle on editable shader view and saves to localStorage
        await setupModernRoute(page, { theme: 'classic', isEditable: true });
        await page.goto('https://www.shadertoy.com/view/Nclczj', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => Boolean(window.ToyPlug && window.ToyPlug.editPage));
        const recentRaw = await page.evaluate(() => window.localStorage.getItem('RecentShaders'));
        expect(recentRaw).toBeTruthy();
        expect(JSON.parse(recentRaw)[0].title).toBe('Kelvin Rings');

        // Reload non-editable /view/Nclczj for remaining checks
        await setupModernRoute(page, { theme: 'classic', isNew: false });
        await page.goto('https://www.shadertoy.com/view/Nclczj', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => Boolean(window.ToyPlug && window.ToyPlug.editPage));

        // 5. Parameters add-on binds to #sCompile, reads CM6 Common pass, and resizes #sViewport
        await page.locator('#sCompile').click();
        await page.waitForFunction(() => {
            var el = document.getElementById('sViewport');
            return Boolean(el && el.style.aspectRatio && el.style.aspectRatio.indexOf('640') !== -1);
        });
        expect(await page.evaluate(() => window.gShaderToy._lastResolution)).toEqual({ w: 640, h: 360 });

        // 6. BBCode toolbar attaches on #sCommentText focus
        await page.locator('#sCommentText').focus();
        await expect(page.locator('.bbcode-button.bbcode-button-row').first()).toBeAttached();

        // 7. Monaco #editorManager injects into .blockEditor
        await page.evaluate(() => {
            window.postMessage({
                type: 'MonacoAssetsData',
                cfg: {
                    monacoLoader: 'data:text/javascript,',
                    monacoEditor: 'data:text/javascript,',
                    monacoEditorVSPath: ''
                }
            }, '*');
        });
        await expect(page.locator('.blockEditor > div > #editorManager')).toBeAttached();
    });

    test('loads cleanly on modern /new DOM and supports Save as new draft without #shaderPublished', async({ page }) => {
        const pageErrors = [];
        page.on('pageerror', err => pageErrors.push(err.message));

        await setupModernRoute(page, { theme: 'dark', isNew: true });
        await page.goto('https://www.shadertoy.com/new', { waitUntil: 'domcontentloaded' });

        await page.waitForFunction(() => Boolean(window.ToyPlug && window.ToyPlug.editPage));
        expect(pageErrors).toEqual([]);

        await page.evaluate(() => {
            window.__saveClicked = false;
            document.getElementById('saveButton').addEventListener('click', () => {
                window.__saveClicked = true;
            });
            window.gShaderToy.mNeedsSave = false;
        });

        await page.locator('.ste-footer').getByText('Save as new draft').click();

        const result = await page.evaluate(() => ({
            id: window.gShaderToy.mInfo.id,
            published: document.getElementById('published').value,
            saveClicked: window.__saveClicked
        }));

        expect(result.id).toBe('-1');
        expect(result.published).toBe('0');
        expect(result.saveClicked).toBe(true);

        // Initialize Monaco alongside parameters add-on and confirm SetShaderFromEditor forwards the 3rd callback
        await page.evaluate(() => {
            window.postMessage({
                type: 'MonacoAssetsData',
                cfg: {
                    monacoLoader: 'data:text/javascript,',
                    monacoEditor: 'data:text/javascript,',
                    monacoEditorVSPath: ''
                }
            }, '*');
        });
        await expect(page.locator('.blockEditor > div > #editorManager')).toBeAttached();

        const callbackResult = await page.evaluate(() => {
            var fired = false;
            var okVal = null;
            window.gShaderToy.SetShaderFromEditor(true, false, function(ok) {
                fired = true;
                okVal = ok;
            });
            return { fired: fired, okVal: okVal };
        });

        expect(callbackResult).toEqual({ fired: true, okVal: true });
    });
});
