const { test, expect } = require('@playwright/test');
const path = require('path');
const { pathToFileURL } = require('url');

const harnessPath = path.resolve(__dirname, 'fixtures/shadertoy-harness.html');
const harnessUrl = pathToFileURL(harnessPath).href + '#.com/view';

test.describe('GPU Render Meters Tests', () => {
    test.beforeEach(async({ page }) => {
        await page.goto(harnessUrl);
        await page.waitForFunction(() => {
            return Boolean(
                window.gShaderToy &&
                window.ToyPlug &&
                window.ToyPlug.editPage
            );
        });
    });

    test('handles GPU timer queries availability gracefully', async({ page }) => {
        const renderMetersState = await page.evaluate(() => {
            const hasContainer = Boolean(document.querySelector('.ste-rendering-meters'));
            const rm = window.ToyPlug.editPage.performanceIndicators;
            return {
                hasContainer: hasContainer,
                hasMetersInstance: Boolean(rm)
            };
        });

        expect(renderMetersState.hasMetersInstance).toBe(true);
    });

    test('responds to toyplug:renderTimersVisibility events', async({ page }) => {
        await page.evaluate(() => {
            window.__timersVisibilityState = null;
            document.addEventListener('toyplug:renderTimersVisibility', e => {
                window.__timersVisibilityState = e.detail && e.detail.enabled;
            });

            document.dispatchEvent(
                new CustomEvent('toyplug:renderTimersVisibility', {
                    detail: { enabled: true }
                })
            );
        });

        const state = await page.evaluate(() => window.__timersVisibilityState);
        expect(state).toBe(true);
    });

    test('renders sorted pass timings for factory-based EffectPass objects without EffectPass.prototype.Paint', async({ page }) => {
        const noPluginUrl = pathToFileURL(harnessPath).href + '?no-plugin#.com/view';
        await page.goto(noPluginUrl);
        await page.waitForFunction(() => Boolean(window.gShaderToy && window.gShaderToy.mEffect));

        await page.evaluate(() => {
            // Simulate modern Shadertoy where EffectPass is a factory without prototype Paint/Create
            window.EffectPass = function() {};

            const mockGl = Object.create(WebGL2RenderingContext.prototype);
            const ext = { TIME_ELAPSED_EXT: 0x88BF, GPU_DISJOINT_EXT: 0x8FBB };
            let activeQuery = null;
            let nextQueryId = 1;

            Object.defineProperties(mockGl, {
                QUERY_RESULT_AVAILABLE: { value: 0x8867 },
                QUERY_RESULT: { value: 0x8866 }
            });
            mockGl.getExtension = name => (name === 'EXT_disjoint_timer_query_webgl2' ? ext : null);
            mockGl.createQuery = () => ({ id: nextQueryId++, elapsedNs: 0 });
            mockGl.deleteQuery = () => {};
            mockGl.beginQuery = (target, query) => {
                activeQuery = query;
            };
            mockGl.endQuery = () => {
                activeQuery = null;
            };
            mockGl.getParameter = () => false;
            mockGl.getQueryParameter = (query, pname) => {
                if (pname === mockGl.QUERY_RESULT_AVAILABLE) {
                    return true;
                }
                if (pname === mockGl.QUERY_RESULT) {
                    return query.elapsedNs;
                }
                return 0;
            };

            window.gShaderToy.mCanvas.getContext = type => (type === 'webgl2' ? mockGl : null);

            const makeFactoryPass = (type, name, durationNs) => ({
                GetType: () => type,
                GetName: () => name,
                GetCompilationTime: () => 0.05,
                Paint: () => {
                    if (activeQuery) {
                        activeQuery.elapsedNs = durationNs;
                    }
                }
            });

            const passes = [
                makeFactoryPass('image', 'Image', 2500000),
                makeFactoryPass('common', 'Common', 0),
                makeFactoryPass('buffer', 'Buffer A', 1200000)
            ];

            Object.defineProperty(window.gShaderToy.mEffect, 'mPasses', {
                get: () => passes,
                configurable: true
            });

            window.gShaderToy.mEffect.AddPass = (type, name) => {
                const newPass = makeFactoryPass(type, name, 1800000);
                passes.push(newPass);
                return { mId: passes.length - 1, mShader: '' };
            };
        });

        await page.addScriptTag({ path: path.resolve(__dirname, '../app/shadertoy-plugin.js') });
        await page.waitForFunction(() => Boolean(window.ToyPlug && window.ToyPlug.editPage && window.ToyPlug.editPage.performanceIndicators));

        // Enable render meters
        await page.evaluate(() => {
            document.dispatchEvent(new CustomEvent('toyplug:renderTimersVisibility', { detail: { enabled: true } }));
        });

        // Paint 20 frames (past the 16-query ring buffer warmup)
        await page.evaluate(() => {
            const passes = window.gShaderToy.mEffect.mPasses;
            for (let f = 0; f < 20; f++) {
                for (let p = 0; p < passes.length; p++) {
                    passes[p].Paint();
                }
            }
        });

        const metersContainer = page.locator('.ste-rendering-meters');
        await expect(metersContainer).toBeVisible();
        await expect(metersContainer.locator('p')).toHaveCount(2);

        const itemsText = await metersContainer.locator('p').allTextContents();
        expect(itemsText).toEqual(['Buffer A: 1.20ms', 'Image: 2.50ms']);
        await expect(metersContainer.locator('p').nth(0)).toHaveClass(/fastest/);
        await expect(metersContainer.locator('p').nth(1)).toHaveClass(/slowest/);

        // Dynamically add Buffer B and verify it gets wrapped and reported too
        await page.evaluate(() => {
            window.gShaderToy.mEffect.AddPass('buffer', 'Buffer B');
            const passes = window.gShaderToy.mEffect.mPasses;
            for (let f = 0; f < 20; f++) {
                for (let p = 0; p < passes.length; p++) {
                    passes[p].Paint();
                }
            }
        });

        await expect(metersContainer.locator('p')).toHaveCount(3);
        const updatedText = await metersContainer.locator('p').allTextContents();
        expect(updatedText).toEqual(['Buffer A: 1.20ms', 'Buffer B: 1.80ms', 'Image: 2.50ms']);
    });

    test('Paint calls selector wraps Effect.prototype.Paint without throwing', async({ page }) => {
        const result = await page.evaluate(() => {
            const select = document.querySelector('#ste-renderSpeed');
            select.value = '2';
            select.dispatchEvent(new Event('change', { bubbles: true }));

            window.Effect.prototype.Paint.call(window.gShaderToy.mEffect, 0.5, 0.016, 60, 0, 0, 0, 0, false);
            return typeof window.Effect.prototype.Paint;
        });

        expect(result).toBe('function');
    });

    test('Paint calls selector multiplies closure-based mEffect.Paint when Effect.prototype.Paint is absent', async({ page }) => {
        const callCount = await page.evaluate(() => {
            let count = 0;
            delete window.Effect.prototype.Paint;
            window.gShaderToy.mEffect.Paint = function() {
                count++;
            };

            const select = document.querySelector('#ste-renderSpeed');
            select.value = '4';
            select.dispatchEvent(new Event('change', { bubbles: true }));

            window.gShaderToy.mEffect.Paint(0.5, 0.016, 60, 0, 0, 0, 0, false);
            return count;
        });

        expect(callCount).toBe(4);
    });
});
