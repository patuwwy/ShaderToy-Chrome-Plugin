const { test, expect } = require('@playwright/test');
const path = require('path');
const { pathToFileURL } = require('url');

const harnessPath = path.resolve(__dirname, 'fixtures/monaco-real-harness.html');
const harnessUrl = pathToFileURL(harnessPath).href + '#.com/view';

test.describe('Monaco Inline Widgets Tests', () => {
    let pageErrors;

    test.beforeEach(async({ page }) => {
        pageErrors = [];
        page.on('pageerror', err => {
            const msg = (err && err.stack) || (err && err.message) || String(err);
            const isBenignMonacoCancel =
                ((err && err.name === 'Canceled') || (err && err.message === 'Canceled')) &&
                msg.includes('editor.main.js');
            if (!isBenignMonacoCancel) {
                pageErrors.push(msg);
            }
        });

        await page.goto(harnessUrl);
        await page.waitForFunction(() => {
            return Boolean(
                window.gShaderToy &&
                window.ToyPlug &&
                window.ToyPlug.editPage &&
                window.ToyPlug.monaco &&
                window.ToyPlug.monaco.o_editor_monaco &&
                window.monaco &&
                window.monaco.editor
            );
        }, { timeout: 15000 });

        await page.locator('#editorManager .tab.monaco').click();
        await expect(page.locator('#editor .monaco-editor')).toBeVisible();
    });

    test.afterEach(() => {
        expect(pageErrors).toEqual([]);
    });

    test('renders color, slider, and checkbox widgets inline at correct positions', async({ page }) => {
        const swatches = page.locator('.ste-monaco-inline-widget .ste-color-swatch');
        const sliders = page.locator('.ste-monaco-inline-widget .ste-inline-slider');
        const checkboxes = page.locator('.ste-monaco-inline-widget .ste-inline-checkbox');

        await expect(swatches).toHaveCount(3);
        await expect(sliders).toHaveCount(2);
        await expect(checkboxes).toHaveCount(1);

        // Verify swatch transforms & colors (none, gamma, srgb)
        const swatchMeta = await swatches.evaluateAll(els => els.map(el => ({
            hex: el.dataset.hex,
            transform: el.dataset.transform
        })));

        expect(swatchMeta[0].transform).toBe('none');
        expect(swatchMeta[0].hex).toBe('#bc4435'); // 0.737*255=188 (bc), 0.268*255=68 (44), 0.207*255=53 (35)

        expect(swatchMeta[1].transform).toBe('gamma');
        // pow(0.25, 1/2.2)=0.5325 -> 136 (88), pow(0.5, 1/2.2)=0.7297 -> 186 (ba), pow(0.75, 1/2.2)=0.8774 -> 224 (e0)
        expect(swatchMeta[1].hex).toBe('#88bae0');

        expect(swatchMeta[2].transform).toBe('srgb');

        // Verify slider attributes (custom min/max vs default 0.0..1.0)
        const sliderMeta = await sliders.evaluateAll(els => els.map(el => ({
            min: el.min,
            max: el.max,
            step: el.step,
            value: el.value
        })));
        expect(sliderMeta[0]).toEqual({ min: '0.05', max: '0.4', step: 'any', value: '0.18125' });
        expect(sliderMeta[1]).toEqual({ min: '0.0', max: '1.0', step: 'any', value: '0.5' });

        // Verify checkbox state
        await expect(checkboxes.first()).toBeChecked();

        // Verify bounding boxes sit inline on the editor lines and don't collapse to 0x0
        const layoutCheck = await page.evaluate(() => {
            const editorBox = document.querySelector('#editor .monaco-editor').getBoundingClientRect();
            const swatchBoxes = Array.from(document.querySelectorAll('.ste-color-swatch')).map(el => el.getBoundingClientRect());
            const sliderBoxes = Array.from(document.querySelectorAll('.ste-inline-slider')).map(el => el.getBoundingClientRect());
            const cbBox = document.querySelector('.ste-inline-checkbox').getBoundingClientRect();

            const lineEls = Array.from(document.querySelectorAll('#editor .view-line'));
            let literalRect = null;
            for (const lineEl of lineEls) {
                const fullText = lineEl.textContent || '';
                const idx = fullText.indexOf('0.18125');
                if (idx !== -1) {
                    const walker = document.createTreeWalker(lineEl, NodeFilter.SHOW_TEXT);
                    let pos = 0;
                    let startNode = null;
                    let startOff = 0;
                    let endNode = null;
                    let endOff = 0;
                    let node;
                    while ((node = walker.nextNode())) {
                        const len = node.nodeValue.length;
                        if (!startNode && pos + len > idx) {
                            startNode = node;
                            startOff = idx - pos;
                        }
                        if (startNode && pos + len >= idx + '0.18125'.length) {
                            endNode = node;
                            endOff = idx + '0.18125'.length - pos;
                            break;
                        }
                        pos += len;
                    }
                    if (startNode && endNode) {
                        const range = document.createRange();
                        range.setStart(startNode, startOff);
                        range.setEnd(endNode, endOff);
                        const r = range.getBoundingClientRect();
                        literalRect = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
                    }
                    break;
                }
            }

            const slotEl = document.querySelector('.ste-monaco-widget-slot-slider');
            const slotRect = slotEl ? slotEl.getBoundingClientRect() : null;

            const findLineMid = needle => {
                const line = lineEls.find(l => (l.textContent || '').includes(needle));
                if (!line) return null;
                const r = line.getBoundingClientRect();
                return (r.top + r.bottom) / 2;
            };
            const swatchMid = (swatchBoxes[0].top + swatchBoxes[0].bottom) / 2;
            const sliderMid = (sliderBoxes[0].top + sliderBoxes[0].bottom) / 2;
            const cbMid = (cbBox.top + cbBox.bottom) / 2;

            return {
                editorBox: { left: editorBox.left, top: editorBox.top, right: editorBox.right, bottom: editorBox.bottom },
                swatchBoxes: swatchBoxes.map(b => ({ left: b.left, top: b.top, right: b.right, width: b.width, height: b.height })),
                sliderBoxes: sliderBoxes.map(b => ({ left: b.left, top: b.top, right: b.right, width: b.width, height: b.height })),
                cbBox: { left: cbBox.left, top: cbBox.top, width: cbBox.width, height: cbBox.height },
                slotRect: slotRect ? { left: slotRect.left, right: slotRect.right, width: slotRect.width } : null,
                literalRect,
                verticalOffsets: {
                    swatch: Math.abs(swatchMid - findLineMid('colHair')),
                    slider: Math.abs(sliderMid - findLineMid('0.18125')),
                    checkbox: Math.abs(cbMid - findLineMid('true'))
                }
            };
        });

        expect(layoutCheck.swatchBoxes[0].width).toBe(14);
        expect(layoutCheck.swatchBoxes[0].height).toBe(14);
        expect(layoutCheck.sliderBoxes[0].width).toBe(75);
        expect(layoutCheck.cbBox.width).toBe(14);
        expect(layoutCheck.slotRect).not.toBeNull();
        expect(layoutCheck.slotRect.width).toBe(87);
        // Vertically centered on their respective view-lines
        expect(layoutCheck.verticalOffsets.swatch).toBeLessThanOrEqual(1);
        expect(layoutCheck.verticalOffsets.slider).toBeLessThanOrEqual(1);
        expect(layoutCheck.verticalOffsets.checkbox).toBeLessThanOrEqual(1);
        // Each subsequent line sits lower vertically
        expect(layoutCheck.swatchBoxes[1].top).toBeGreaterThan(layoutCheck.swatchBoxes[0].top);
        expect(layoutCheck.sliderBoxes[0].top).toBeGreaterThan(layoutCheck.swatchBoxes[2].top);
        expect(layoutCheck.sliderBoxes[1].top).toBeGreaterThan(layoutCheck.sliderBoxes[0].top);
        expect(layoutCheck.cbBox.top).toBeGreaterThan(layoutCheck.sliderBoxes[1].top);
        // Inside editor horizontal bounds and slider sits strictly before literal without overlapping
        expect(layoutCheck.sliderBoxes[0].left).toBeGreaterThan(layoutCheck.editorBox.left + 40);
        expect(layoutCheck.sliderBoxes[0].right).toBeLessThan(layoutCheck.editorBox.right);
        expect(layoutCheck.literalRect).not.toBeNull();
        expect(layoutCheck.sliderBoxes[0].right).toBeLessThanOrEqual(layoutCheck.literalRect.left + 1);
    });

    test('slider drag streams live uniforms, preserves DOM node, formats floats, and commits single undo step', async({ page }) => {
        const slider = page.locator('.ste-inline-slider').first();
        await page.evaluate(() => {
            window.__sliderElBefore = document.querySelectorAll('.ste-inline-slider')[0];
        });

        // Simulate multi-step drag: 3 input events followed by change
        await slider.evaluate(el => {
            const fireInput = val => {
                el.value = String(val);
                el.dispatchEvent(new Event('input', { bubbles: true }));
            };
            fireInput(0.1);
            fireInput(0.25);
            fireInput(0.3333334);
            el.dispatchEvent(new Event('change', { bubbles: true }));
        });

        const state = await page.evaluate(() => {
            const elAfter = document.querySelectorAll('.ste-inline-slider')[0];
            const model = window.ToyPlug.monaco.o_editor_monaco.getModel();
            return {
                sameDomNode: elAfter === window.__sliderElBefore,
                text: model.getValue(),
                calls: window.gShaderToy._liveUniformCalls
            };
        });

        expect(state.sameDomNode).toBe(true);
        expect(state.text).toContain('/*slider min=0.05 max=0.4*/0.333333;');

        // BeginLiveUniform called once on first input, UpdateLiveUniform called on subsequent inputs
        const beginCalls = state.calls.filter(c => c.fn === 'BeginLiveUniform');
        const updateCalls = state.calls.filter(c => c.fn === 'UpdateLiveUniform');
        expect(beginCalls).toHaveLength(1);
        expect(beginCalls[0].type).toBe('float');
        expect(beginCalls[0].value).toEqual([0.1]);
        expect(updateCalls.length).toBeGreaterThanOrEqual(2);
        expect(updateCalls[updateCalls.length - 1].value).toEqual([0.333333]);

        // Integer slider value must still format as float with .0
        const slider2 = page.locator('.ste-inline-slider').nth(1);
        await slider2.evaluate(el => {
            el.value = '0';
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        });
        const textAfterZero = await page.evaluate(() => window.ToyPlug.monaco.o_editor_monaco.getModel().getValue());
        expect(textAfterZero).toContain('/*slider*/0.0;');

        // Single undo on slider2 restores 0.5, second undo restores slider1's 0.18125!
        await page.evaluate(() => {
            window.ToyPlug.monaco.o_editor_monaco.getModel().undo();
        });
        const afterUndo1 = await page.evaluate(() => window.ToyPlug.monaco.o_editor_monaco.getModel().getValue());
        expect(afterUndo1).toContain('/*slider*/0.5;');
        expect(afterUndo1).toContain('/*slider min=0.05 max=0.4*/0.333333;');

        await page.evaluate(() => {
            window.ToyPlug.monaco.o_editor_monaco.getModel().undo();
        });
        const afterUndo2 = await page.evaluate(() => window.ToyPlug.monaco.o_editor_monaco.getModel().getValue());
        expect(afterUndo2).toContain('/*slider min=0.05 max=0.4*/0.18125;');
    });

    test('color picker edits RGB, Hex, Transform, strips const in BeginLiveUniform, and commits on Escape', async({ page }) => {
        const swatch = page.locator('.ste-color-swatch').first();
        await swatch.click();

        const popup = page.locator('.ste-color-picker');
        await expect(popup).toBeVisible();

        // Switch format to Hex and enter FF8000
        await popup.locator('.ste-color-picker-format').selectOption('1');
        const hexInput = popup.locator('.ste-color-picker-field input').first();
        await hexInput.fill('FF8000');
        await hexInput.press('Enter');

        // Check live uniform BeginLiveUniform stripped `const ` on `const vec3 colHair = /*color*/vec3(...)`
        const afterHex = await page.evaluate(() => ({
            text: window.ToyPlug.monaco.o_editor_monaco.getModel().getValue(),
            calls: window.gShaderToy._liveUniformCalls
        }));

        expect(afterHex.text).toContain('const vec3 colHair = /*color*/vec3(1.000, 0.502, 0.000);');
        const beginCall = afterHex.calls.find(c => c.fn === 'BeginLiveUniform');
        expect(beginCall).toBeTruthy();
        expect(beginCall.type).toBe('vec3');
        expect(beginCall.code).toContain('vec3 colHair = /*color*/uLiveValueM');
        expect(beginCall.code).not.toContain('const vec3 colHair = /*color*/uLiveValueM');

        // Switch Transform to gamma -> updates comment and applies pow(x, 2.2)
        await popup.locator('.ste-color-picker-apply-mode').selectOption('gamma');
        const afterGamma = await page.evaluate(() => window.ToyPlug.monaco.o_editor_monaco.getModel().getValue());
        expect(afterGamma).toContain('/*color transform=gamma*/vec3(1.000, 0.220, 0.000);');

        // Verify Reset button restores original RGB color under current mode
        await popup.locator('.ste-color-picker-apply-mode').selectOption('none');
        await popup.locator('.ste-color-picker-reset').click();
        const afterReset = await page.evaluate(() => window.ToyPlug.monaco.o_editor_monaco.getModel().getValue());
        expect(afterReset).toContain('const vec3 colHair = /*color*/vec3(0.737, 0.268, 0.207);');

        // Apply a fresh edit again, then Escape to close and commit single undo entry
        await popup.locator('.ste-color-picker-apply-mode').selectOption('gamma');
        await hexInput.fill('FF8000');
        await hexInput.press('Enter');
        await page.keyboard.press('Escape');
        await expect(popup).toHaveCount(0);

        // Single undo restores both comment & vec3 to original baseline
        await page.evaluate(() => {
            window.ToyPlug.monaco.o_editor_monaco.getModel().undo();
        });
        const afterUndo = await page.evaluate(() => window.ToyPlug.monaco.o_editor_monaco.getModel().getValue());
        expect(afterUndo).toContain('const vec3 colHair = /*color*/vec3(0.737, 0.268, 0.207);');
    });

    test('checkbox widget toggles true/false and updates live uniform', async({ page }) => {
        const checkbox = page.locator('.ste-inline-checkbox').first();
        await expect(checkbox).toBeChecked();

        await checkbox.click();
        await expect(checkbox).not.toBeChecked();

        const state = await page.evaluate(() => ({
            text: window.ToyPlug.monaco.o_editor_monaco.getModel().getValue(),
            calls: window.gShaderToy._liveUniformCalls
        }));

        expect(state.text).toContain('bool enabled = /*checkbox*/false;');
        const beginCall = state.calls.find(c => c.fn === 'BeginLiveUniform');
        expect(beginCall).toBeTruthy();
        expect(beginCall.type).toBe('bool');
        expect(beginCall.value).toEqual([false]);
    });

    test('lifecycle: ChangePass ends live uniform, compile cancels with force, editor switch ends, invalidation ends', async({ page }) => {
        // Activate a live uniform on pass 0 via slider
        const slider = page.locator('.ste-inline-slider').first();
        await slider.evaluate(el => {
            el.value = '0.2';
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        });
        expect(await page.evaluate(() => window.ToyPlug.monaco.inlineWidgets.isLiveEditActive())).toBe(true);

        // 1. Switch to Common pass (#tab1) -> calls EndLiveUniform and renders Common pass widgets
        await page.locator('#tab1').click();
        const afterTab1 = await page.evaluate(() => ({
            activeDoc: window.gShaderToy.mActiveDoc,
            isLiveActive: window.ToyPlug.monaco.inlineWidgets.isLiveEditActive(),
            endCalls: window.gShaderToy._liveUniformCalls.filter(c => c.fn === 'EndLiveUniform')
        }));
        expect(afterTab1.activeDoc).toBe(1);
        expect(afterTab1.isLiveActive).toBe(false);
        expect(afterTab1.endCalls).toHaveLength(1);
        await expect(page.locator('.ste-inline-slider')).toHaveCount(1);
        await expect(page.locator('.ste-color-swatch')).toHaveCount(1);

        // 2. Activate live uniform on Common pass, then trigger compileShader() -> CancelLiveUniform + forceRecompile=true
        await page.locator('.ste-inline-slider').first().evaluate(el => {
            el.value = '1.5';
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        });
        expect(await page.evaluate(() => window.ToyPlug.monaco.inlineWidgets.isLiveEditActive())).toBe(true);

        await page.evaluate(() => window.ToyPlug.monaco.compileShader());
        const afterCompile = await page.evaluate(() => ({
            isLiveActive: window.ToyPlug.monaco.inlineWidgets.isLiveEditActive(),
            cancelCalls: window.gShaderToy._liveUniformCalls.filter(c => c.fn === 'CancelLiveUniform'),
            compileCalls: window.gShaderToy._compileCalls
        }));
        expect(afterCompile.isLiveActive).toBe(false);
        expect(afterCompile.cancelCalls).toHaveLength(1);
        expect(afterCompile.compileCalls[0].forceRecompile).toBe(true);

        // 3. Activate live uniform on Buffer A (#tab2), then switch to Original Editor -> calls EndLiveUniform
        await page.locator('#tab2').click();
        await page.locator('.ste-inline-slider').first().evaluate(el => {
            el.value = '0.8';
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        });
        expect(await page.evaluate(() => window.ToyPlug.monaco.inlineWidgets.isLiveEditActive())).toBe(true);

        await page.locator('#editorManager .tab').first().click();
        const afterSwitchOriginal = await page.evaluate(() => ({
            isLiveActive: window.ToyPlug.monaco.inlineWidgets.isLiveEditActive(),
            endCalls: window.gShaderToy._liveUniformCalls.filter(c => c.fn === 'EndLiveUniform')
        }));
        expect(afterSwitchOriginal.isLiveActive).toBe(false);
        expect(afterSwitchOriginal.endCalls).toHaveLength(2);

        // 4. Switch back to Monaco and delete comment of active widget -> sync detects invalidation and ends live uniform
        await page.locator('#editorManager .tab.monaco').click();
        await page.locator('.ste-inline-slider').first().evaluate(el => {
            el.value = '0.6';
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        });
        expect(await page.evaluate(() => window.ToyPlug.monaco.inlineWidgets.isLiveEditActive())).toBe(true);

        await page.evaluate(() => {
            const model = window.ToyPlug.monaco.o_editor_monaco.getModel();
            model.setValue(model.getValue().replace('/*slider*/', ''));
        });
        const afterInvalidate = await page.evaluate(() => ({
            isLiveActive: window.ToyPlug.monaco.inlineWidgets.isLiveEditActive(),
            endCalls: window.gShaderToy._liveUniformCalls.filter(c => c.fn === 'EndLiveUniform')
        }));
        expect(afterInvalidate.isLiveActive).toBe(false);
        expect(afterInvalidate.endCalls).toHaveLength(3);
        await expect(page.locator('.ste-inline-slider')).toHaveCount(0);
    });

    test('forwards SetShaderFromEditor callback and syncs Monaco edits on Save (submit flow)', async({ page }) => {
        await page.locator('#editorManager .tab.monaco').click();
        await expect(page.locator('.ste-inline-slider')).toHaveCount(2);

        // 1. Edit code in Monaco and simulate openSubmitShaderForm(false): Save() then SetShaderFromEditor(true, false, cb)
        const submitAfterEdit = await page.evaluate(() => {
            var st = window.gShaderToy;
            var model = window.ToyPlug.monaco.o_editor_monaco.getModel();
            var updatedCode = model.getValue().replace('0.5', '0.77');
            model.setValue(updatedCode);

            st.mSaveInFlight = true;
            var saved = st.Save();
            var callbackFired = false;
            var callbackArg = null;

            st.SetShaderFromEditor(true, false, function(ok) {
                callbackFired = true;
                callbackArg = ok;
                st.mSaveInFlight = false;
            });

            return {
                savedCode: saved.renderpass[0].code,
                callbackFired: callbackFired,
                callbackArg: callbackArg,
                mSaveInFlight: st.mSaveInFlight,
                lastCompileCall: st._compileCalls[st._compileCalls.length - 1]
            };
        });

        expect(submitAfterEdit.savedCode).toContain('0.77');
        expect(submitAfterEdit.callbackFired).toBe(true);
        expect(submitAfterEdit.callbackArg).toBe(true);
        expect(submitAfterEdit.mSaveInFlight).toBe(false);
        expect(submitAfterEdit.lastCompileCall).toMatchObject({
            forceRecompile: true,
            fromScript: false,
            hasCallback: true
        });

        // 2. Activate inline slider live edit, then submit: Save ends live edit & syncs, SetShaderFromEditor forwards callback
        await page.locator('.ste-inline-slider').nth(1).evaluate(el => {
            el.value = '0.88';
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        });
        expect(await page.evaluate(() => window.ToyPlug.monaco.inlineWidgets.isLiveEditActive())).toBe(true);

        const submitDuringLiveEdit = await page.evaluate(() => {
            var st = window.gShaderToy;
            st.mSaveInFlight = true;
            var saved = st.Save();
            var liveAfterSave = window.ToyPlug.monaco.inlineWidgets.isLiveEditActive();
            var callbackFired = false;
            var callbackArg = null;

            st.SetShaderFromEditor(true, false, function(ok) {
                callbackFired = true;
                callbackArg = ok;
                st.mSaveInFlight = false;
            });

            return {
                savedCode: saved.renderpass[0].code,
                liveAfterSave: liveAfterSave,
                callbackFired: callbackFired,
                callbackArg: callbackArg,
                mSaveInFlight: st.mSaveInFlight,
                lastCompileCall: st._compileCalls[st._compileCalls.length - 1]
            };
        });

        expect(submitDuringLiveEdit.liveAfterSave).toBe(false);
        expect(submitDuringLiveEdit.savedCode).toContain('0.88');
        expect(submitDuringLiveEdit.callbackFired).toBe(true);
        expect(submitDuringLiveEdit.callbackArg).toBe(true);
        expect(submitDuringLiveEdit.mSaveInFlight).toBe(false);
        expect(submitDuringLiveEdit.lastCompileCall).toMatchObject({
            forceRecompile: true,
            fromScript: false,
            hasCallback: true
        });
    });
});
