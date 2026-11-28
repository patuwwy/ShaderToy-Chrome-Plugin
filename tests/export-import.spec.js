const { test, expect } = require('@playwright/test');
const path = require('path');
const { pathToFileURL } = require('url');

const harnessPath = path.resolve(__dirname, 'fixtures/shadertoy-harness.html');
const harnessUrl = pathToFileURL(harnessPath).href + '#.com/view';

test.describe('Shader Export, Import, and Draft Duplication Tests', () => {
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

    test('Save as new draft resets ID to -1 and triggers draft submission', async({ page }) => {
        const draftBtn = page.locator('.ste-footer').getByText('Save as new draft');
        await expect(draftBtn).toBeAttached();

        await page.evaluate(() => {
            window.__submitCalled = false;
            window.openSubmitShaderForm = function(update) {
                window.__submitCalled = true;
                window.__submitArg = update;
            };
            window.gShaderToy.mNeedsSave = false;
        });

        await draftBtn.click();

        const submitCalled = await page.evaluate(() => window.__submitCalled);
        expect(submitCalled).toBe(true);

        const currentId = await page.evaluate(() => window.gShaderToy.mInfo.id);
        expect(currentId).toBe('-1');

        const currentUsername = await page.evaluate(() => window.gShaderToy.mInfo.username);
        expect(currentUsername).toBe('None');

        const publishedVal = await page.locator('#published').inputValue();
        expect(publishedVal).toBe('0');
    });

    test('Export button triggers JSON download with current shader payload', async({ page }) => {
        const exportBtn = page.locator('.ste-footer').getByText('Export', { exact: true });
        await expect(exportBtn).toBeAttached();

        await page.evaluate(() => {
            window.__downloadedJson = null;
            window.__downloadedFileName = null;
            window.ToyPlug.common.downloadJson = function(filename, content) {
                window.__downloadedFileName = filename;
                window.__downloadedJson = JSON.parse(content);
            };
        });

        await exportBtn.click();

        const filename = await page.evaluate(() => window.__downloadedFileName);
        expect(filename).toBe('test_shader_id.json');

        const json = await page.evaluate(() => window.__downloadedJson);
        expect(json).toBeTruthy();
        expect(json.info).toBeTruthy();
        expect(json.renderpass).toBeTruthy();
    });

    test('renders Export as ZIP and Import controls in footer', async({ page }) => {
        const zipBtn = page.locator('.ste-footer').getByText('ZIP');
        await expect(zipBtn).toBeAttached();

        const importBtn = page.locator('.ste-footer').getByText('Import');
        await expect(importBtn).toBeAttached();
    });

    test('Export ZIP button builds JSZip archive with readme.txt and shader JSON, and triggers download', async({ page }) => {
        const zipBtn = page.locator('.ste-footer .download-zip');
        await expect(zipBtn).toBeAttached();

        await page.evaluate(() => {
            window.__downloadZipBlob = null;
            window.__downloadZipFilename = null;
            window.__zipContents = null;

            window.ToyPlug.common.downloadBlob = function(filename, blob) {
                window.__downloadZipFilename = filename;
                window.__downloadZipBlob = blob;

                window.JSZip.loadAsync(blob).then(async zip => {
                    const files = Object.keys(zip.files);
                    const readme = await zip.file('readme.txt').async('string');
                    const jsonName = window.gShaderToy.mInfo.id + '.json';
                    const jsonStr = await zip.file(jsonName).async('string');

                    window.__zipContents = {
                        files: files,
                        readme: readme,
                        json: JSON.parse(jsonStr)
                    };
                });
            };
        });

        await zipBtn.click();

        await page.waitForFunction(() => window.__zipContents !== null);

        const filename = await page.evaluate(() => window.__downloadZipFilename);
        expect(filename).toBe('mockuser - Test Mock Shader.zip');

        const zipData = await page.evaluate(() => window.__zipContents);
        expect(zipData.files).toContain('readme.txt');
        expect(zipData.files).toContain('test_shader_id.json');

        // Verify readme.txt content
        expect(zipData.readme).toContain('Test Mock Shader');
        expect(zipData.readme).toContain('mockuser');
        expect(zipData.readme).toContain('Tags: test, webgl, mock');
        expect(zipData.readme).toContain('Mock shader description');

        // Verify JSON payload
        expect(zipData.json.info.id).toBe('test_shader_id');
        expect(zipData.json.info.name).toBe('Test Mock Shader');
        expect(zipData.json.renderpass.length).toBe(3);
    });

    test('Import button uploads JSON file, destroys existing passes, and loads shader into gShaderToy', async({ page }) => {
        const importBtn = page.locator('.ste-footer').getByText('Import');
        await expect(importBtn).toBeAttached();

        await page.evaluate(() => {
            window.__destroyedPasses = [];
            const originalDestroy = window.gShaderToy.mEffect.DestroyPass;
            window.gShaderToy.mEffect.DestroyPass = function(idx) {
                window.__destroyedPasses.push(idx);
                return originalDestroy.call(this, idx);
            };
        });

        const newShader = {
            info: {
                id: 'imported_999',
                name: 'Fresh Imported Shader',
                username: 'ImportArtist',
                description: 'Imported test description',
                tags: ['imported', 'cool'],
                published: 1
            },
            renderpass: [
                {
                    name: 'Image',
                    code: 'void mainImage(out vec4 fragColor, in vec2 fragCoord) {\n    fragColor = vec4(0.5, 0.5, 0.5, 1.0);\n}'
                }
            ]
        };

        const fileChooserPromise = page.waitForEvent('filechooser');
        await importBtn.click();
        const fileChooser = await fileChooserPromise;

        await fileChooser.setFiles({
            name: 'my_imported_shader.json',
            mimeType: 'application/json',
            buffer: Buffer.from(JSON.stringify(newShader))
        });

        await page.waitForFunction(() => window.gShaderToy.mInfo.id === 'imported_999');

        const state = await page.evaluate(() => ({
            id: window.gShaderToy.mInfo.id,
            name: window.gShaderToy.mInfo.name,
            username: window.gShaderToy.mInfo.username,
            passesRemaining: window.gShaderToy.mEffect.mPasses.length,
            destroyedCount: window.__destroyedPasses.length,
            imageCode: window.gShaderToy.mPass[0].mDocs.getValue()
        }));

        expect(state.id).toBe('imported_999');
        expect(state.name).toBe('Fresh Imported Shader');
        expect(state.username).toBe('ImportArtist');
        expect(state.passesRemaining).toBe(0);
        expect(state.destroyedCount).toBeGreaterThanOrEqual(1);
        expect(state.imageCode).toContain('fragColor = vec4(0.5, 0.5, 0.5, 1.0)');
    });

    test('Import button displays alert when uploaded JSON file is invalid', async({ page }) => {
        const importBtn = page.locator('.ste-footer').getByText('Import');
        await expect(importBtn).toBeAttached();

        let alertMessage = '';
        page.once('dialog', async dialog => {
            expect(dialog.type()).toBe('alert');
            alertMessage = dialog.message();
            await dialog.accept();
        });

        const fileChooserPromise = page.waitForEvent('filechooser');
        await importBtn.click();
        const fileChooser = await fileChooserPromise;

        await fileChooser.setFiles({
            name: 'corrupt_shader.json',
            mimeType: 'application/json',
            buffer: Buffer.from('{ broken json content: invalid syntax...')
        });

        await expect.poll(() => alertMessage).toBe('Failed to load shader!');

        // Verify original shader remains untouched
        const currentId = await page.evaluate(() => window.gShaderToy.mInfo.id);
        expect(currentId).toBe('test_shader_id');
    });
});
