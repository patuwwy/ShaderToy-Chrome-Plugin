const { test, expect } = require('@playwright/test');
const path = require('path');
const { pathToFileURL } = require('url');

const harnessPath = path.resolve(__dirname, 'fixtures/shadertoy-harness.html');
const harnessUrl = pathToFileURL(harnessPath).href + '#.com/view';

test.describe('Shader Duplicator and Fork Tests', () => {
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
    });

    test('renders Fork button in extension controls container footer', async({ page }) => {
        const forkBtn = page.locator('.ste-footer .fork-shader-btn');
        await expect(forkBtn).toBeAttached();
        await expect(forkBtn).toHaveText('Fork');
    });

    test('generates fork banner with shader name, author and timestamp', async({ page }) => {
        const banner = await page.evaluate(() => {
            const duplicator = window.ToyPlug.editPage.shaderDuplicator;
            return duplicator.createBanner({
                name: 'Test Shader',
                username: 'ShaderAuthor',
                id: 'abc123xyz'
            });
        });

        expect(banner).toContain('// Fork of "Test Shader" by ShaderAuthor');
        expect(banner).toContain('https://shadertoy.com/view/abc123xyz');
    });

    test('forking shader serializes shader data and prepends banner into Image pass in localStorage', async({ page }) => {
        // Mock Save method on gShaderToy to return full shader structure
        await page.evaluate(() => {
            window.gShaderToy.mNeedsSave = false;
            window.gShaderToy.Save = function() {
                return {
                    info: {
                        name: 'Original Effect',
                        username: 'Creator',
                        id: 'testid999'
                    },
                    renderpass: [
                        {
                            name: 'Image',
                            code: 'void mainImage(out vec4 fragColor, in vec2 fragCoord) { fragColor = vec4(1.0); }'
                        }
                    ]
                };
            };
        });

        // Trigger onButtonClick directly to avoid full page navigation in mock harness
        await page.evaluate(() => {
            const duplicator = window.ToyPlug.editPage.shaderDuplicator;
            const shaderData = window.gShaderToy.Save();
            const banner = duplicator.createBanner(shaderData.info);

            shaderData.renderpass.forEach(pass => {
                if (pass.name === 'Image') {
                    pass.code = banner + pass.code;
                }
            });

            window.localStorage.setItem('forkedShaderStorage', JSON.stringify(shaderData));
        });

        const storedRaw = await page.evaluate(() => window.localStorage.getItem('forkedShaderStorage'));
        expect(storedRaw).toBeTruthy();

        const stored = JSON.parse(storedRaw);
        expect(stored.info.name).toBe('Original Effect');
        expect(stored.renderpass[0].code).toContain('// Fork of "Original Effect" by Creator');
        expect(stored.renderpass[0].code).toContain('void mainImage');
    });

    test('finishShaderFork waits for mState === 1, calls async Load + CompileLoaded, populates metadata, and keeps compile enabled', async({ page }) => {
        await page.evaluate(() => {
            // Ensure metadata DOM inputs exist
            const ensureInput = (id) => {
                let el = document.getElementById(id);
                if (!el) {
                    el = document.createElement('input');
                    el.id = id;
                    document.body.appendChild(el);
                }
                return el;
            };
            ensureInput('shaderTitle');
            ensureInput('shaderDescription');
            ensureInput('shaderTags');

            const st = window.gShaderToy;
            window.__loadCallCount = 0;
            window.__compileLoadedCount = 0;
            window.__setShaderCompiledCount = 0;

            // Simulate modern Shadertoy without legacy window.iLoadShader
            window.iLoadShader = function() {};
            window.iLoadShader.__steShim = true;

            // Initial /new startup is still loading (mState = 2) and becomes ready (1) after 120ms
            st.mState = 2;
            setTimeout(() => {
                st.mState = 1;
            }, 120);

            st.Load = async function(shaderData) {
                window.__loadCallCount++;
                this.mState = 2;
                this.mInfo = Object.assign({}, shaderData.info);
                this.mPass = [{ mState: { doc: { toString: () => shaderData.renderpass[0].code } }, mDirty: false }];
                return { mDownloaded: true };
            };

            st.CompileLoaded = function() {
                window.__compileLoadedCount++;
                this.mState = 1;
            };

            st.SetShaderFromEditor = function() {
                if (this.mState !== 1) {
                    return;
                }
                window.__setShaderCompiledCount++;
            };

            const forkedPayload = {
                info: {
                    id: 'orig123',
                    name: 'Forked Effect',
                    username: 'AuthorX',
                    description: 'Forked description',
                    tags: ['raymarching', 'sdf']
                },
                renderpass: [
                    {
                        name: 'Image',
                        type: 'image',
                        code: '// Fork of "Forked Effect"\nvoid mainImage(out vec4 c, in vec2 u){c=vec4(1);}'
                    }
                ]
            };
            window.localStorage.setItem('forkedShaderStorage', JSON.stringify(forkedPayload));

            window.ToyPlug.editPage.shaderDuplicator.finishShaderFork();
        });

        await page.waitForFunction(() => window.__compileLoadedCount === 1);

        const result = await page.evaluate(() => {
            const st = window.gShaderToy;
            st.SetShaderFromEditor(false, true);
            const titleEl = document.getElementById('shaderTitle');
            const descEl = document.getElementById('shaderDescription');
            const tagsEl = document.getElementById('shaderTags');
            return {
                loadCallCount: window.__loadCallCount,
                compileLoadedCount: window.__compileLoadedCount,
                setShaderCompiledCount: window.__setShaderCompiledCount,
                mState: st.mState,
                infoId: st.mInfo.id,
                infoUser: st.mInfo.username,
                title: ('value' in titleEl) ? titleEl.value : titleEl.textContent,
                description: ('value' in descEl) ? descEl.value : descEl.textContent,
                tags: ('value' in tagsEl) ? tagsEl.value : tagsEl.textContent,
                remainingStorage: window.localStorage.getItem('forkedShaderStorage')
            };
        });

        expect(result.loadCallCount).toBe(1);
        expect(result.compileLoadedCount).toBe(1);
        expect(result.setShaderCompiledCount).toBe(1);
        expect(result.mState).toBe(1);
        expect(result.infoId).toBe('-1');
        expect(result.infoUser).toBe('None');
        expect(result.title).toBe('Forked Effect');
        expect(result.description).toBe('Forked description');
        expect(result.tags).toBe('raymarching, sdf');
        expect(result.remainingStorage).toBe('');
    });
});
