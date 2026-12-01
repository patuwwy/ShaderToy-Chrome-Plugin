const { test, expect } = require('@playwright/test');
const path = require('path');
const { pathToFileURL } = require('url');

const harnessPath = path.resolve(__dirname, 'fixtures/shadertoy-harness.html');
const closureHarnessUrl = pathToFileURL(harnessPath).href + '?closure-watch=1#.com/view';
const unhookedHarnessUrl = pathToFileURL(harnessPath).href + '?closure-watch=1&no-capture-hook=1#.com/view';

test.describe('Closure-Scoped IIFE Preload Bridge Tests', () => {
    test('captures ShaderToy constructor and gShaderToy instance via initWatchCapture bridge', async({ page }) => {
        const pageErrors = [];
        page.on('pageerror', err => pageErrors.push(err.message));

        await page.goto(closureHarnessUrl);
        await page.waitForFunction(() => {
            return Boolean(
                typeof window.ShaderToy === 'function' &&
                window.gShaderToy &&
                window.ToyPlug &&
                window.ToyPlug.editPage
            );
        });

        expect(pageErrors).toEqual([]);

        // Verify Export, Export ZIP, Import, Fork, and REC buttons all mounted
        const footer = page.locator('.ste-footer');
        await expect(footer.getByText('Export', { exact: true })).toBeAttached();
        await expect(footer.getByText('ZIP')).toBeAttached();
        await expect(footer.getByText('Import')).toBeAttached();
        await expect(footer.locator('.fork-shader-btn')).toBeAttached();
        await expect(footer.locator('.ste-record-btn')).toBeAttached();

        // Verify Monaco editor initializes and syncs with captured gShaderToy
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

        await page.waitForFunction(() => {
            return Boolean(window.ToyPlug && window.ToyPlug.monaco && window.ToyPlug.monaco.o_editor_monaco);
        });

        // Verify MouseUniforms calls closure-based mEffect.SetMouse on slider input
        const sliderX = page.locator('.toyplug-controls-container .mouse-uniforms input[type="range"]').nth(0);
        await sliderX.evaluate(el => {
            el.value = '145';
            el.dispatchEvent(new Event('input', { bubbles: true }));
        });

        const lastMouse = await page.evaluate(() => window.gShaderToy.mEffect._lastMouse);
        expect(lastMouse).toBeTruthy();
        expect(lastMouse.posX).toBe(145);
    });

    test('renders extension footer controls without uncaught errors even if gShaderToy is completely absent', async({ page }) => {
        const pageErrors = [];
        page.on('pageerror', err => pageErrors.push(err.message));

        await page.goto(unhookedHarnessUrl);
        await page.waitForFunction(() => {
            return Boolean(window.ToyPlug && window.ToyPlug.editPage);
        });

        expect(pageErrors).toEqual([]);

        const footer = page.locator('.ste-footer');
        await expect(footer.getByText('Export', { exact: true })).toBeAttached();
        await expect(footer.locator('.ste-record-btn')).toBeAttached();
    });
});
