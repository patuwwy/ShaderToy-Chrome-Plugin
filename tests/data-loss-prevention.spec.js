const { test, expect } = require('@playwright/test');
const path = require('path');
const { pathToFileURL } = require('url');

const harnessPath = path.resolve(__dirname, 'fixtures/shadertoy-harness.html');
const harnessUrl = pathToFileURL(harnessPath).href + '#.com/view';

const FORK_CONFIRM_MSG =
    'This shader has unsaved changes. Forking now may cause you to lose edits in the current draft.\n\n' +
    'Save first, or use "Save as new draft" instead of Fork. Continue anyway?';

const SAVE_AS_DRAFT_CONFIRM_MSG =
    'Current shader will be saved as new draft. Page will be reloaded. Continue?';

test.describe('Priority 1: Data Loss Prevention Tests', () => {
    test.beforeEach(async({ page }) => {
        await page.goto(harnessUrl);
        await page.waitForFunction(() => {
            return Boolean(
                window.gShaderToy &&
                window.ToyPlug &&
                window.ToyPlug.editPage &&
                window.ToyPlug.editPage.shaderDuplicator
            );
        });

        // Initialize clean state in main world
        await page.evaluate(() => {
            window.localStorage.removeItem('forkedShaderStorage');
            window.gShaderToy.mInfo = {
                id: 'original_id_123',
                name: 'Original Shader Name',
                username: 'OriginalAuthor'
            };
            window.__submitCalled = false;
            window.__submitArg = null;
            window.openSubmitShaderForm = function(update) {
                window.__submitCalled = true;
                window.__submitArg = update;
            };
        });
    });

    test.describe('Fork confirmation with unsaved changes (Issue #59)', () => {
        test('dismissing the confirm dialog aborts forking and does not write to storage', async({ page }) => {
            await page.evaluate(() => {
                window.gShaderToy.mNeedsSave = true;
            });

            const forkBtn = page.locator('.ste-footer .fork-shader-btn');
            await expect(forkBtn).toBeAttached();

            let dialogReceived = false;
            const dialogPromise = page.waitForEvent('dialog');
            const clickPromise = forkBtn.click();

            const dialog = await dialogPromise;
            dialogReceived = true;
            expect(dialog.type()).toBe('confirm');
            expect(dialog.message()).toBe(FORK_CONFIRM_MSG);

            await dialog.dismiss();
            await clickPromise;

            expect(dialogReceived).toBe(true);
            const stored = await page.evaluate(() => window.localStorage.getItem('forkedShaderStorage'));
            expect(stored).toBeNull();
        });

        test('accepting the confirm dialog proceeds with fork and writes banner to storage', async({ page }) => {
            await page.evaluate(() => {
                window.gShaderToy.mNeedsSave = true;
                window.addEventListener('beforeunload', e => {
                    e.preventDefault();
                    e.returnValue = '';
                });
            });

            const forkBtn = page.locator('.ste-footer .fork-shader-btn');
            await expect(forkBtn).toBeAttached();

            let capturedMessage = '';
            page.on('dialog', async dialog => {
                if (dialog.type() === 'confirm') {
                    capturedMessage = dialog.message();
                    await dialog.accept();
                } else if (dialog.type() === 'beforeunload') {
                    await dialog.dismiss();
                }
            });

            await forkBtn.click();

            expect(capturedMessage).toBe(FORK_CONFIRM_MSG);

            const storedRaw = await page.evaluate(() => window.localStorage.getItem('forkedShaderStorage'));
            expect(storedRaw).not.toBeNull();

            const stored = JSON.parse(storedRaw);
            expect(stored.info.name).toBe('Original Shader Name');
            expect(stored.renderpass[0].code).toContain('// Fork of "Original Shader Name" by OriginalAuthor');
        });

        test('forking when shader has no unsaved changes proceeds without confirm dialog', async({ page }) => {
            await page.evaluate(() => {
                window.gShaderToy.mNeedsSave = false;
                window.addEventListener('beforeunload', e => {
                    e.preventDefault();
                    e.returnValue = '';
                });
            });

            let confirmDialogTriggered = false;
            page.on('dialog', async dialog => {
                if (dialog.type() === 'confirm') {
                    confirmDialogTriggered = true;
                    await dialog.accept();
                } else if (dialog.type() === 'beforeunload') {
                    await dialog.dismiss();
                }
            });

            const forkBtn = page.locator('.ste-footer .fork-shader-btn');
            await forkBtn.click();

            expect(confirmDialogTriggered).toBe(false);
            const storedRaw = await page.evaluate(() => window.localStorage.getItem('forkedShaderStorage'));
            expect(storedRaw).not.toBeNull();
        });
    });

    test.describe('Save as new draft confirmation with unsaved changes', () => {
        test('dismissing confirm dialog cancels save and keeps original shader ID and username', async({ page }) => {
            await page.evaluate(() => {
                window.gShaderToy.mNeedsSave = true;
            });

            const draftBtn = page.locator('.ste-footer').getByText('Save as new draft');
            await expect(draftBtn).toBeAttached();

            let dialogReceived = false;
            const dialogPromise = page.waitForEvent('dialog');
            const clickPromise = draftBtn.click();

            const dialog = await dialogPromise;
            dialogReceived = true;
            expect(dialog.type()).toBe('confirm');
            expect(dialog.message()).toBe(SAVE_AS_DRAFT_CONFIRM_MSG);

            await dialog.dismiss();
            await clickPromise;

            expect(dialogReceived).toBe(true);

            const state = await page.evaluate(() => ({
                id: window.gShaderToy.mInfo.id,
                username: window.gShaderToy.mInfo.username,
                submitCalled: window.__submitCalled
            }));

            expect(state.id).toBe('original_id_123');
            expect(state.username).toBe('OriginalAuthor');
            expect(state.submitCalled).toBe(false);
        });

        test('accepting confirm dialog resets ID to -1 and submits draft form', async({ page }) => {
            await page.evaluate(() => {
                window.gShaderToy.mNeedsSave = true;
            });

            const draftBtn = page.locator('.ste-footer').getByText('Save as new draft');
            await expect(draftBtn).toBeAttached();

            let dialogReceived = false;
            const dialogPromise = page.waitForEvent('dialog');
            const clickPromise = draftBtn.click();

            const dialog = await dialogPromise;
            dialogReceived = true;
            expect(dialog.type()).toBe('confirm');
            expect(dialog.message()).toBe(SAVE_AS_DRAFT_CONFIRM_MSG);

            await dialog.accept();
            await clickPromise;

            expect(dialogReceived).toBe(true);

            const state = await page.evaluate(() => ({
                id: window.gShaderToy.mInfo.id,
                username: window.gShaderToy.mInfo.username,
                submitCalled: window.__submitCalled,
                submitArg: window.__submitArg
            }));

            expect(state.id).toBe('-1');
            expect(state.username).toBe('None');
            expect(state.submitCalled).toBe(true);
            expect(state.submitArg).toBe(false);
        });

        test('saving as new draft when no unsaved changes submits directly without confirm dialog', async({ page }) => {
            await page.evaluate(() => {
                window.gShaderToy.mNeedsSave = false;
            });

            let dialogTriggered = false;
            page.on('dialog', () => {
                dialogTriggered = true;
            });

            const draftBtn = page.locator('.ste-footer').getByText('Save as new draft');
            await draftBtn.click();

            expect(dialogTriggered).toBe(false);

            const state = await page.evaluate(() => ({
                id: window.gShaderToy.mInfo.id,
                username: window.gShaderToy.mInfo.username,
                submitCalled: window.__submitCalled
            }));

            expect(state.id).toBe('-1');
            expect(state.username).toBe('None');
            expect(state.submitCalled).toBe(true);
        });
    });
});
