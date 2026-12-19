const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const harnessPath = path.resolve(__dirname, 'fixtures/shadertoy-harness.html');
const harnessUrl = pathToFileURL(harnessPath).href + '#.com/view';
const parametersScriptSource = fs.readFileSync(
    path.resolve(__dirname, '../app/add-ons/shadertoy-plugin-parameters.js'),
    'utf-8'
);

test.describe('Custom Parameters Add-on Tests', () => {
    test.beforeEach(async({ page }) => {
        await page.goto(harnessUrl);
        await page.waitForFunction(() => {
            return Boolean(
                window.gShaderToy &&
                window.ToyPlug &&
                window.ToyPlug.editPage
            );
        });

        // Inject shadertoy-plugin-parameters.js
        await page.evaluate(() => {
            const script = document.createElement('script');
            script.src = '../../app/add-ons/shadertoy-plugin-parameters.js';
            document.body.appendChild(script);
        });
    });

    test('parses custom parameters comment block and sets custom canvas resolution', async({ page }) => {
        // Setup Common pass tab (id=1) with valid custom parameters JSON block
        const parametersJson = [
            '/* shadertoy-plugin parameters',
            '{',
            '    "canvas": {',
            '        "width": 1280,',
            '        "height": 720',
            '    }',
            '}',
            '*/'
        ].join('\n');

        await page.evaluate(code => {
            // Mock common tab image indicator as expected by getParameters()
            const tab1 = document.getElementById('tab1');
            if (tab1 && !tab1.querySelector('img[src="/img/common.png"]')) {
                const img = document.createElement('img');
                img.src = '/img/common.png';
                tab1.appendChild(img);
            }

            // Set Common pass code
            window.gShaderToy.mPass[1].mDocs.setValue(code);
            window.gShaderToy.iSetResolution = function(w, h) {
                this.mCanvas.width = w;
                this.mCanvas.height = h;
            };

            // Trigger re-evaluation via compile button click
            document.getElementById('compileButton').click();
        }, parametersJson);

        // Wait for parameter changes to apply to canvas style
        await page.waitForFunction(() => {
            const el = document.getElementById('demogl');
            return Boolean(el && el.getAttribute('style') && el.getAttribute('style').includes('aspect-ratio'));
        });

        const canvas = page.locator('#demogl');
        const canvasStyle = await canvas.getAttribute('style');
        expect(canvasStyle).toContain('aspect-ratio: 1280 / 720');
        expect(canvasStyle).toContain('margin: auto');
    });

    test('injects custom textures into mEffect when specified in parameters', async({ page }) => {
        const textureParams = [
            '/* shadertoy-plugin parameters',
            '{',
            '    "textures": [',
            '        "https://example.com/custom_texture.png"',
            '    ]',
            '}',
            '*/'
        ].join('\n');

        await page.evaluate(code => {
            const tab1 = document.getElementById('tab1');
            if (tab1 && !tab1.querySelector('img[src="/img/common.png"]')) {
                const img = document.createElement('img');
                img.src = '/img/common.png';
                tab1.appendChild(img);
            }

            window.gShaderToy.mPass[1].mDocs.setValue(code);

            // Record calls to NewTexture
            window.__newTextureCalls = [];
            window.gShaderToy.mEffect.NewTexture = function(pass, channel, config) {
                window.__newTextureCalls.push({ pass: pass, channel: channel, config: config });
            };

            document.getElementById('compileButton').click();
        }, textureParams);

        // Wait for texture injection call
        await page.waitForFunction(() => (window.__newTextureCalls || []).length > 0);

        const newTextureCalls = await page.evaluate(() => window.__newTextureCalls || []);
        expect(newTextureCalls.length).toBeGreaterThanOrEqual(1);
        expect(newTextureCalls[0].channel).toBe(0);
        expect(newTextureCalls[0].config.mSrc).toBe('https://example.com/custom_texture.png');
    });
});

test.describe('Modern Shadertoy Custom Parameters Tests', () => {
    function buildModernParamsHtml({ commonCode, asyncLoad = false, imagePassId = 0, commonPassId = 1 }) {
        const encodedCommon = JSON.stringify(commonCode);
        return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head><meta charset="utf-8"><title>ShaderToy Plugin - Custom params</title></head>
<body>
    <div id="sPlayer" style="width: 1033px; height: 611px;">
        <canvas id="sViewport" class="playerCanvas" width="1032" height="580" style="width: 1032px; height: 580px;"></canvas>
        <div id="sResolution">1032 x 580</div>
    </div>
    <div id="passManager">
        <div id="tab${commonPassId}" class="tab selected"><img class="tabImage" src="/img/common.png"><label>Common</label></div>
        <div id="tab${imagePassId}" class="tab"><img class="tabImage" src="/img/image.png"><label>Image</label></div>
    </div>
    <img id="sCompile" class="uiButton" alt="Compile">
    <script>
        (function() {
            var canvas = document.getElementById('sViewport');
            var curW = 1032;
            var curH = 580;
            var commonText = ${encodedCommon};
            var calls = window.__steCalls = {
                effectNewTexture: [],
                passNewTexture: [],
                compileSome: [],
                setResolution: [],
                lockResolution: [],
                iSetResolution: [],
                requestFrame: 0,
                windowResize: 0,
                setShaderFromEditor: 0
            };

            window.addEventListener('resize', function() {
                calls.windowResize += 1;
            });

            function isShaderAssetExternId(m) {
                return typeof m === 'string' && /^[A-Za-z0-9]{6}$/.test(m);
            }
            function isLocalShaderMediaPath(m) {
                return typeof m !== 'string' || m.length < 8 || m.indexOf('://') >= 0 || m.indexOf('//') === 0 || m.indexOf('..') >= 0
                    ? false
                    : m.indexOf('/media/') === 0;
            }
            function isAllowedNewTextureInput(m) {
                if (m === null || m.mType === null) return true;
                if (!isShaderAssetExternId(m.mID)) return false;
                if (m.mType === 'texture') return isLocalShaderMediaPath(m.mSrc);
                return true;
            }

            function makePass(type, name, passIndex) {
                return {
                    GetType: function() { return type; },
                    GetName: function() { return name; },
                    NewTexture: function(slot, inputInfo, mBuffers, inputs, isPaused, xres, yres) {
                        calls.passNewTexture.push({
                            passIndex: passIndex,
                            slot: slot,
                            inputInfo: inputInfo,
                            hasBuffers: Boolean(mBuffers),
                            isPaused: isPaused,
                            xres: xres,
                            yres: yres
                        });
                        return { mFailed: false, mNeedsShaderCompile: true };
                    }
                };
            }

            var passes = [];
            passes[${imagePassId}] = makePass('image', 'Image', ${imagePassId});
            passes[${commonPassId}] = makePass('common', 'Common', ${commonPassId});

            var mPass = [];
            mPass[${imagePassId}] = {
                mState: { doc: { toString: function() { return 'void mainImage(out vec4 c, in vec2 u) { c = vec4(1.0); }'; } } },
                mDirty: false
            };
            mPass[${commonPassId}] = {
                mState: { doc: { toString: function() { return commonText; } } },
                mDirty: false
            };

            var mEffect = {
                mBuffers: { mock: true },
                mPasses: passes,
                GetResolution: function() { return [curW, curH]; },
                SetResolution: function(w, h) {
                    calls.setResolution.push([w, h]);
                    curW = w;
                    curH = h;
                    canvas.width = w;
                    canvas.height = h;
                },
                LockResolution: function(locked) {
                    calls.lockResolution.push(Boolean(locked));
                },
                IsPaused: function() { return false; },
                NewTexture: function(passIdx, channel, input) {
                    var allowed = isAllowedNewTextureInput(input);
                    calls.effectNewTexture.push({ passIdx: passIdx, channel: channel, input: input, allowed: allowed });
                    if (!allowed) {
                        return { mFailed: true, mNeedsShaderCompile: false };
                    }
                    return { mFailed: false, mNeedsShaderCompile: false };
                },
                CompileSome: function(passIds, force) {
                    calls.compileSome.push({ passIds: passIds, force: force });
                },
                RequestFrame: function() {
                    calls.requestFrame += 1;
                }
            };

            window.gShaderToy = {
                mCanvas: canvas,
                mEffect: mEffect,
                mPass: mPass,
                mState: ${asyncLoad ? 2 : 1},
                mEffectReady: ${asyncLoad ? 'false' : 'true'},
                getNumPasses: function() { return passes.length; },
                getPassType: function(i) { return passes[i].GetType(); },
                iSetResolution: function(w, h) {
                    calls.iSetResolution.push([w, h]);
                    document.getElementById('sResolution').textContent = w + ' x ' + h;
                },
                SetShaderFromEditor: function() {
                    calls.setShaderFromEditor += 1;
                },
                setCommonCodeForTest: function(code) {
                    commonText = code;
                }
            };

            if (${asyncLoad}) {
                setTimeout(function() {
                    window.gShaderToy.mState = 1;
                    window.gShaderToy.mEffectReady = true;
                }, 400);
            }
        })();
    </script>
    <script src="/ste/shadertoy-plugin-parameters.js"></script>
</body>
</html>`;
    }

    async function setupModernPage(page, options) {
        const html = buildModernParamsHtml(options);
        await page.route('https://www.shadertoy.com/**', async route => {
            const url = new URL(route.request().url());
            if (url.pathname === '/view/lX33z8') {
                return route.fulfill({ status: 200, contentType: 'text/html', body: html });
            }
            if (url.pathname === '/ste/shadertoy-plugin-parameters.js') {
                return route.fulfill({ status: 200, contentType: 'application/javascript', body: parametersScriptSource });
            }
            return route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
        });
        await page.goto('https://www.shadertoy.com/view/lX33z8');
    }

    test('normalizes same-origin Shadertoy media URL and uses 6-char mID on mEffect.NewTexture', async({ page }) => {
        const pageErrors = [];
        page.on('pageerror', err => pageErrors.push(err.message));

        await setupModernPage(page, {
            commonCode: [
                '/* shadertoy-plugin parameters',
                '{',
                '    "textures": ["https://www.shadertoy.com/media/shaders/XllSzr.jpg"]',
                '}',
                '*/'
            ].join('\n')
        });

        await page.waitForFunction(() => window.__steCalls && window.__steCalls.effectNewTexture.length > 0);
        const calls = await page.evaluate(() => window.__steCalls);

        expect(calls.effectNewTexture).toHaveLength(1);
        expect(calls.effectNewTexture[0].allowed).toBe(true);
        expect(calls.effectNewTexture[0].passIdx).toBe(0);
        expect(calls.effectNewTexture[0].channel).toBe(0);
        expect(calls.effectNewTexture[0].input.mSrc).toBe('/media/shaders/XllSzr.jpg');
        expect(calls.effectNewTexture[0].input.mID).toMatch(/^[A-Za-z0-9]{6}$/);
        expect(calls.passNewTexture).toHaveLength(0);
        expect(calls.requestFrame).toBeGreaterThanOrEqual(1);
        expect(pageErrors).toEqual([]);
    });

    test('falls back to mEffect.mPasses[imagePassId].NewTexture for external URL and Base64 data URI', async({ page }) => {
        const pageErrors = [];
        page.on('pageerror', err => pageErrors.push(err.message));

        const dataUri = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=';

        await setupModernPage(page, {
            commonCode: [
                '/* shadertoy-plugin parameters',
                '{',
                '    "textures": [',
                '        "https://i.postimg.cc/Y98KxTJm/test.jpg",',
                `        "${dataUri}"`,
                '    ]',
                '}',
                '*/'
            ].join('\n')
        });

        await page.waitForFunction(() => window.__steCalls && window.__steCalls.passNewTexture.length === 2);
        const calls = await page.evaluate(() => window.__steCalls);

        expect(calls.effectNewTexture).toHaveLength(2);
        expect(calls.effectNewTexture[0].allowed).toBe(false);
        expect(calls.effectNewTexture[1].allowed).toBe(false);

        expect(calls.passNewTexture).toHaveLength(2);
        expect(calls.passNewTexture[0].passIndex).toBe(0);
        expect(calls.passNewTexture[0].slot).toBe(0);
        expect(calls.passNewTexture[0].inputInfo.mSrc).toBe('https://i.postimg.cc/Y98KxTJm/test.jpg');
        expect(calls.passNewTexture[1].passIndex).toBe(0);
        expect(calls.passNewTexture[1].slot).toBe(1);
        expect(calls.passNewTexture[1].inputInfo.mSrc).toBe(dataUri);

        expect(calls.compileSome).toEqual([{ passIds: [0], force: false }]);
        expect(calls.requestFrame).toBeGreaterThanOrEqual(1);
        expect(pageErrors).toEqual([]);
    });

    test('applies custom canvas resolution without mEffect.mCanvas or ResizeBuffers and locks resolution', async({ page }) => {
        const pageErrors = [];
        page.on('pageerror', err => pageErrors.push(err.message));

        await setupModernPage(page, {
            commonCode: [
                '/* shadertoy-plugin parameters',
                '{',
                '    "canvas": { "width": 800, "height": 800 }',
                '}',
                '*/'
            ].join('\n')
        });

        await page.waitForFunction(() => window.__steCalls && window.__steCalls.setResolution.length > 0);
        const result = await page.evaluate(() => ({
            calls: window.__steCalls,
            canvasStyle: document.getElementById('sViewport').getAttribute('style'),
            canvasWidth: document.getElementById('sViewport').width,
            canvasHeight: document.getElementById('sViewport').height,
            resText: document.getElementById('sResolution').textContent
        }));

        expect(result.calls.lockResolution).toEqual([true]);
        expect(result.calls.setResolution).toEqual([[800, 800]]);
        expect(result.calls.iSetResolution).toEqual([[800, 800]]);
        expect(result.calls.requestFrame).toBeGreaterThanOrEqual(1);
        expect(result.calls.windowResize).toBe(0);
        expect(result.canvasStyle).toContain('aspect-ratio: 800 / 800');
        expect(result.canvasStyle).toContain('height: auto');
        expect(result.canvasStyle).toContain('margin: auto');
        expect(result.canvasWidth).toBe(800);
        expect(result.canvasHeight).toBe(800);
        expect(result.resText).toBe('800 x 800');
        expect(pageErrors).toEqual([]);
    });

    test('waits for async load readiness and re-evaluates on SetShaderFromEditor (Alt+Enter)', async({ page }) => {
        const pageErrors = [];
        page.on('pageerror', err => pageErrors.push(err.message));

        await setupModernPage(page, {
            asyncLoad: true,
            commonCode: [
                '/* shadertoy-plugin parameters',
                '{',
                '    "textures": ["https://www.shadertoy.com/media/shaders/XllSzr.jpg"]',
                '}',
                '*/'
            ].join('\n')
        });

        // Should wait until mState === 1 and mEffectReady === true (~400ms)
        await page.waitForFunction(() => window.__steCalls && window.__steCalls.effectNewTexture.length === 1);

        // Update Common code and trigger SetShaderFromEditor (Alt+Enter path)
        await page.evaluate(() => {
            window.gShaderToy.setCommonCodeForTest([
                '/* shadertoy-plugin parameters',
                '{',
                '    "textures": ["https://i.postimg.cc/updated.jpg"],',
                '    "canvas": { "width": 640, "height": 480 }',
                '}',
                '*/'
            ].join('\n'));
            window.gShaderToy.SetShaderFromEditor(false, false);
        });

        await page.waitForFunction(() => window.__steCalls && window.__steCalls.passNewTexture.length === 1);
        const calls = await page.evaluate(() => window.__steCalls);

        expect(calls.setShaderFromEditor).toBe(1);
        expect(calls.passNewTexture[0].inputInfo.mSrc).toBe('https://i.postimg.cc/updated.jpg');
        expect(calls.setResolution).toEqual([[640, 480]]);
        expect(calls.lockResolution).toEqual([true]);
        expect(pageErrors).toEqual([]);
    });
});
