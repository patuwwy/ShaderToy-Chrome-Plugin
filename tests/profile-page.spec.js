const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

const HARNESS_PATH = path.resolve(__dirname, 'fixtures/shadertoy-profile-harness.html');
const HARNESS_HTML = fs.readFileSync(HARNESS_PATH, 'utf-8');

const SANITIZE_PATH = path.resolve(__dirname, '../app/scripts/node-sanitize-filename.js');
const JSZIP_PATH = path.resolve(__dirname, '../app/scripts/jszip-3.1.5.js');
const PLUGIN_PATH = path.resolve(__dirname, '../app/shadertoy-plugin.js');
const COMMON_PATH = path.resolve(__dirname, '../app/shadertoy-plugin-common.js');
const PROFILE_PATH = path.resolve(__dirname, '../app/shadertoy-plugin-profile.js');

test.describe('Priority 3: Profile Page Tests', () => {
    async function setupProfilePage(page, { steState = null, emptyHead = false, delayedTable = false } = {}) {
        // Set localStorage state before page scripts run
        if (steState !== null) {
            await page.addInitScript(state => {
                window.localStorage.setItem('STE-state', JSON.stringify(state));
            }, steState);
        }

        // Mock shader preview image requests to prevent 404 network errors
        await page.route('**/media/shaders/**', route => {
            route.fulfill({
                status: 200,
                contentType: 'image/jpeg',
                body: Buffer.from('')
            });
        });

        // Mock profile page HTML
        await page.route('https://www.shadertoy.com/profile*', async route => {
            let html = HARNESS_HTML;
            if (emptyHead) {
                html = '<!DOCTYPE html><html><head></head><body>Redirect Test</body></html>';
            } else if (delayedTable) {
                // Table starts empty without tr+tr rows
                html = html.replace(/<tr>\s*<td><img[\s\S]*?<\/tbody>/, '</tbody>');
            }
            await route.fulfill({
                status: 200,
                contentType: 'text/html',
                body: html
            });
        });

        await page.goto('https://www.shadertoy.com/profile');

        if (!emptyHead) {
            // Load scripts in order like contentscript.js
            await page.addScriptTag({ path: SANITIZE_PATH });
            await page.addScriptTag({ path: JSZIP_PATH });
            await page.addScriptTag({ path: PLUGIN_PATH });
            await page.addScriptTag({ path: COMMON_PATH });
            await page.addScriptTag({ path: PROFILE_PATH });
        } else {
            // Evaluate profile script from body so <head> textContent stays empty
            const profileSource = fs.readFileSync(PROFILE_PATH, 'utf-8');
            await page.evaluate(src => {
                const s = document.createElement('script');
                s.textContent = src;
                document.body.appendChild(s);
            }, profileSource);
        }
    }

    test('default profile view (alternateProfile: false) renders SortableShaderList and ShaderDownload without TilesView', async({ page }) => {
        await setupProfilePage(page, { steState: { alternateProfile: false } });

        // Body should NOT have alternate-profile class
        await expect(page.locator('body')).not.toHaveClass(/alternate-profile/);
        await expect(page.locator('.tiles-wrapper')).toHaveCount(0);

        // ShaderDownload button is appended to #userData
        const downloadBtn = page.locator('#userData .formButtonSmall.formButton-extension');
        await expect(downloadBtn).toBeVisible();
        await expect(downloadBtn).toHaveText('DOWNLOAD ALL SHADERS');

        // SortableShaderList attaches preview images (.bigPreview) inside shader links
        const bigPreviews = page.locator('#divShaders tr + tr a img.bigPreview');
        await expect(bigPreviews).toHaveCount(8); // Attached on constructor + waitForShaders
    });

    test('alternate profile view (alternateProfile: true) groups shaders into status tile lists with jump headers', async({ page }) => {
        await setupProfilePage(page, { steState: { alternateProfile: true } });

        // Body has alternate-profile class
        await expect(page.locator('body')).toHaveClass(/alternate-profile/);

        // .tiles-wrapper is inserted before .divUser
        const isBeforeUser = await page.evaluate(() => {
            const tiles = document.querySelector('.tiles-wrapper');
            const divUser = document.querySelector('#content .divUser');
            return Boolean(tiles && divUser && (tiles.compareDocumentPosition(divUser) & Node.DOCUMENT_POSITION_FOLLOWING));
        });
        expect(isBeforeUser).toBe(true);

        // Status tile groups created (each item created per parse tick)
        const publicTiles = page.locator('.tiles-wrapper ul.list.public li.shader');
        await expect(publicTiles.first()).toBeVisible();

        const draftTiles = page.locator('.tiles-wrapper ul.list.draft li.shader');
        await expect(draftTiles.first()).toBeVisible();

        const unlistedTiles = page.locator('.tiles-wrapper ul.list.unlisted li.shader');
        await expect(unlistedTiles.first()).toBeVisible();

        // Header bar with group navigation links prepended to body
        const headerBar = page.locator('.toyPlugHeader');
        await expect(headerBar).toBeVisible();
        await expect(headerBar.locator('a')).toHaveCount(4); // "Original part" + 3 status groups
    });

    test('ShaderDownload collects all shader IDs, fetches batches, and calls downloadJson', async({ page }) => {
        let capturedPayload = '';

        await page.route('https://www.shadertoy.com/shadertoy', async route => {
            capturedPayload = route.request().postData() || '';
            const mockResponse = [
                { info: { id: 'abc123', username: 'mockuser', name: 'Raymarched Clouds' } },
                { info: { id: 'def456', username: 'mockuser', name: 'WIP Fluid Sim' } },
                { info: { id: 'ghi789', username: 'mockuser', name: 'Private SDF Test' } },
                { info: { id: 'jkl012', username: 'mockuser', name: 'Audio Visualizer' } }
            ];
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify(mockResponse)
            });
        });

        await setupProfilePage(page, { steState: { alternateProfile: false } });

        await page.evaluate(() => {
            window.__downloadedJsonFilename = null;
            window.__downloadedJsonPayload = null;
            window.ToyPlug.common.downloadJson = function(filename, jsonStr) {
                window.__downloadedJsonFilename = filename;
                window.__downloadedJsonPayload = JSON.parse(jsonStr);
            };
        });

        const downloadBtn = page.locator('#userData .formButtonSmall.formButton-extension');
        await downloadBtn.click();

        await page.waitForFunction(() => window.__downloadedJsonFilename !== null);

        // Verify request payload contains all collected IDs
        const decodedPayload = decodeURIComponent(capturedPayload);
        expect(decodedPayload).toContain('abc123');
        expect(decodedPayload).toContain('def456');
        expect(decodedPayload).toContain('ghi789');
        expect(decodedPayload).toContain('jkl012');

        // Verify final downloaded file
        const filename = await page.evaluate(() => window.__downloadedJsonFilename);
        expect(filename).toBe('mockuser.json');

        const downloadedData = await page.evaluate(() => window.__downloadedJsonPayload);
        expect(Array.isArray(downloadedData)).toBe(true);
        expect(downloadedData.length).toBe(4);
    });

    test('unauthenticated visit (!document.head.textContent) redirects to /signin', async({ page }) => {
        let signInRequested = false;

        await page.route('https://www.shadertoy.com/signin*', async route => {
            await route.fulfill({
                status: 200,
                contentType: 'text/html',
                body: '<html><body>Sign In Page</body></html>'
            });
            signInRequested = true;
        });

        await setupProfilePage(page, { emptyHead: true });

        await expect.poll(() => signInRequested).toBe(true);
        await expect(page).toHaveURL(/\/signin/);
    });

    test('waitForShaders polls and initializes once asynchronous table rows are populated', async({ page }) => {
        await setupProfilePage(page, { steState: { alternateProfile: true }, delayedTable: true });

        // Initially no tiles because table has no rows
        await expect(page.locator('.tiles-wrapper ul.list.public li.shader')).toHaveCount(0);

        // Inject shader row asynchronously
        await page.evaluate(() => {
            const tbody = document.querySelector('#divShaders table tbody');
            const row = document.createElement('tr');
            row.innerHTML = '<td>Icon</td><td><a href="/view/async1">Async Shader</a></td><td>10</td><td>1</td><td>Public</td><td>2026-11-15</td><td></td>';
            tbody.appendChild(row);
        });

        // The polling loop in waitForShaders will detect the newly added row
        await expect(page.locator('.tiles-wrapper ul.list.public li.shader')).toHaveCount(1);
    });

    test('groups by Status column when License column (e.g. CC-BY-NC-SA-4.0) is present', async({ page }) => {
        const pageErrors = [];
        page.on('pageerror', err => pageErrors.push(err.message));

        await setupProfilePage(page, { steState: { alternateProfile: true }, delayedTable: true });

        await page.evaluate(() => {
            const table = document.querySelector('#divShaders table');
            table.innerHTML = `
                <tbody>
                    <tr>
                        <td></td><td></td><td>⇕ Name</td><td>⇕ Created</td><td>⇕ Status</td><td>⇕ License</td><td>Options</td><td>Options</td>
                    </tr>
                    <tr>
                        <td></td><td><a href="/view/lic1">Licensed Shader</a></td><td><a href="/view/lic1">Licensed Shader</a></td><td>2026-12-01</td><td>private</td><td>CC-BY-NC-SA-4.0</td><td>Delete</td><td>Export</td>
                    </tr>
                </tbody>
            `;
        });

        await expect(page.locator('.tiles-wrapper ul.list.private li.shader')).toHaveCount(1);
        await expect(page.locator('.tiles-wrapper ul.list[data-status="CC-BY-NC-SA-4.0"]')).toHaveCount(0);
        expect(pageErrors).toEqual([]);
    });

    test.describe('Modern Profile CSS Grid (#shadersTable.shadersGrid)', () => {
        function buildModernProfileHtml() {
            return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head><title>Shadertoy Profile</title></head>
<body>
    <div id="header">
        <div id="headerBlock2">
            <a href="/browse">Browse</a>
        </div>
    </div>
    <div id="content">
        <div class="divUser">
            <div id="userData">
                <div>Username: patu</div>
            </div>
            <div id="divShaders">
                <div id="shadersTable" class="shadersGrid">
                    <div class="shadersGridHead">
                        <div class="shadersGridHeadCell"></div>
                        <div class="shadersGridHeadCell"></div>
                        <div class="shadersGridHeadCell shadersGridHeadSort">⇕ Name</div>
                        <div class="shadersGridHeadCell shadersGridHeadSort">⇕ Created</div>
                        <div class="shadersGridHeadCell shadersGridHeadSort">⇕ Modified</div>
                        <div class="shadersGridHeadCell shadersGridHeadSort">⇕ Published</div>
                        <div class="shadersGridHeadCell shadersGridHeadSort">⇕ Views</div>
                        <div class="shadersGridHeadCell shadersGridHeadSort">⇕ Likes</div>
                        <div class="shadersGridHeadCell shadersGridHeadSort">⇕ Comments</div>
                        <div class="shadersGridHeadCell shadersGridHeadSort">⇕ Status</div>
                        <div class="shadersGridHeadCell shadersGridHeadSort">⇕ License</div>
                        <div class="shadersGridHeadCell">Delete</div>
                        <div class="shadersGridHeadCell">Export</div>
                    </div>
                    <div class="shadersGridBody">
                        <div class="shadersGridRow">
                            <div class="shadersGridCell tableCellThumb"><a class="regular shaderThumbLink" href="/view/aaa111"></a></div>
                            <div class="shadersGridCell"></div>
                            <div class="shadersGridCell tableCellName"><a class="regular" href="/view/aaa111">Morph Bl</a></div>
                            <div class="shadersGridCell">2025-11-01</div>
                            <div class="shadersGridCell">2025-11-01</div>
                            <div class="shadersGridCell"></div>
                            <div class="shadersGridCell">0</div>
                            <div class="shadersGridCell">0</div>
                            <div class="shadersGridCell">0</div>
                            <div class="shadersGridCell">private</div>
                            <div class="shadersGridCell">CC-BY-NC-SA-4.0</div>
                            <div class="shadersGridCell shadersGridCellAction"></div>
                            <div class="shadersGridCell shadersGridCellAction"></div>
                        </div>
                        <div class="shadersGridRow">
                            <div class="shadersGridCell tableCellThumb"><a class="regular shaderThumbLink" href="/view/bbb222"></a></div>
                            <div class="shadersGridCell"></div>
                            <div class="shadersGridCell tableCellName"><a class="regular" href="/view/bbb222">Blob Trap</a></div>
                            <div class="shadersGridCell">2023-03-19</div>
                            <div class="shadersGridCell">2023-03-19</div>
                            <div class="shadersGridCell">2023-03-19</div>
                            <div class="shadersGridCell">567</div>
                            <div class="shadersGridCell">28</div>
                            <div class="shadersGridCell">4</div>
                            <div class="shadersGridCell">public + api</div>
                            <div class="shadersGridCell">CC-BY-NC-SA-4.0</div>
                            <div class="shadersGridCell shadersGridCellAction"></div>
                            <div class="shadersGridCell shadersGridCellAction"></div>
                        </div>
                        <div class="shadersGridRow">
                            <div class="shadersGridCell tableCellThumb"><a class="regular shaderThumbLink" href="/view/ccc333"></a></div>
                            <div class="shadersGridCell"></div>
                            <div class="shadersGridCell tableCellName"><a class="regular" href="/view/ccc333">Unlisted Study</a></div>
                            <div class="shadersGridCell">2024-05-10</div>
                            <div class="shadersGridCell">2024-05-10</div>
                            <div class="shadersGridCell"></div>
                            <div class="shadersGridCell">12</div>
                            <div class="shadersGridCell">1</div>
                            <div class="shadersGridCell">0</div>
                            <div class="shadersGridCell">unlisted</div>
                            <div class="shadersGridCell">CC-BY-NC-SA-4.0</div>
                            <div class="shadersGridCell shadersGridCellAction"></div>
                            <div class="shadersGridCell shadersGridCellAction"></div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</body>
</html>`;
        }

        async function setupModernProfilePage(page, steState, { url = 'https://www.shadertoy.com/profile/?show=shaders', html = buildModernProfileHtml() } = {}) {
            await page.addInitScript(state => {
                window.localStorage.setItem('STE-state', JSON.stringify(state));
            }, steState);

            await page.route('**/media/shaders/**', route => {
                route.fulfill({ status: 200, contentType: 'image/jpeg', body: Buffer.from('') });
            });

            await page.route('https://www.shadertoy.com/profile**', async route => {
                await route.fulfill({
                    status: 200,
                    contentType: 'text/html',
                    body: html
                });
            });

            await page.goto(url);
            await page.addScriptTag({ path: SANITIZE_PATH });
            await page.addScriptTag({ path: JSZIP_PATH });
            await page.addScriptTag({ path: PLUGIN_PATH });
            await page.addScriptTag({ path: COMMON_PATH });
            await page.addScriptTag({ path: PROFILE_PATH });
        }

        test('alternateProfile: true groups CSS Grid shaders by Status using .tableCellName titles without duplicates', async({ page }) => {
            const pageErrors = [];
            page.on('pageerror', err => pageErrors.push(err.message));

            await setupModernProfilePage(page, { alternateProfile: true });

            await expect(page.locator('body')).toHaveClass(/alternate-profile/);
            await expect(page.locator('.tiles-wrapper ul.list.private li.shader')).toHaveCount(1);
            await expect(page.locator('.tiles-wrapper ul.list.private .shader-name')).toHaveText('Morph Bl');
            await expect(page.locator('.tiles-wrapper ul.list.publicapi li.shader')).toHaveCount(1);
            await expect(page.locator('.tiles-wrapper ul.list.publicapi .shader-name')).toHaveText('Blob Trap');
            await expect(page.locator('.tiles-wrapper ul.list.unlisted li.shader')).toHaveCount(1);
            await expect(page.locator('.tiles-wrapper ul.list.unlisted .shader-name')).toHaveText('Unlisted Study');
            await expect(page.locator('.tiles-wrapper ul.list[data-status="CC-BY-NC-SA-4.0"]')).toHaveCount(0);

            const headerBar = page.locator('.toyPlugHeader');
            await expect(headerBar).toBeVisible();
            await expect(headerBar.locator('a')).toHaveCount(4);
            expect(pageErrors).toEqual([]);
        });

        test('ShaderDownload collects all shader IDs from CSS Grid rows and calls downloadJson', async({ page }) => {
            let capturedPayload = '';

            await page.route('https://www.shadertoy.com/shadertoy', async route => {
                capturedPayload = route.request().postData() || '';
                const mockResponse = [
                    { info: { id: 'aaa111', username: 'patu', name: 'Morph Bl' } },
                    { info: { id: 'bbb222', username: 'patu', name: 'Blob Trap' } },
                    { info: { id: 'ccc333', username: 'patu', name: 'Unlisted Study' } }
                ];
                await route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify(mockResponse)
                });
            });

            await setupModernProfilePage(page, { alternateProfile: false });

            await page.evaluate(() => {
                window.__downloadedJsonFilename = null;
                window.__downloadedJsonPayload = null;
                window.ToyPlug.common.downloadJson = function(filename, jsonStr) {
                    window.__downloadedJsonFilename = filename;
                    window.__downloadedJsonPayload = JSON.parse(jsonStr);
                };
            });

            await page.locator('#userData .formButtonSmall.formButton-extension').click();
            await page.waitForFunction(() => window.__downloadedJsonFilename !== null);

            const decodedPayload = decodeURIComponent(capturedPayload);
            expect(decodedPayload).toContain('aaa111');
            expect(decodedPayload).toContain('bbb222');
            expect(decodedPayload).toContain('ccc333');
            expect(await page.evaluate(() => window.__downloadedJsonFilename)).toBe('patu.json');
            expect(await page.evaluate(() => window.__downloadedJsonPayload.length)).toBe(3);
        });

        test('alternateProfile: false initializes cleanly on CSS Grid without duplicate .bigPreview images', async({ page }) => {
            const pageErrors = [];
            page.on('pageerror', err => pageErrors.push(err.message));

            await setupModernProfilePage(page, { alternateProfile: false });

            await expect(page.locator('body')).not.toHaveClass(/alternate-profile/);
            await expect(page.locator('#divShaders .bigPreview')).toHaveCount(0);
            await expect(page.locator('#userData .formButtonSmall.formButton-extension')).toHaveText('DOWNLOAD ALL SHADERS');
            expect(pageErrors).toEqual([]);
        });

        test('non-shaders tab (?show=config) does not apply alternate-profile even when #divShaders is absent', async({ page }) => {
            const pageErrors = [];
            page.on('pageerror', err => pageErrors.push(err.message));

            const configHtml = `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head><title>Shadertoy Profile - Config</title></head>
<body>
    <div id="header">
        <div id="headerBlock2">
            <a href="/browse">Browse</a>
        </div>
    </div>
    <div id="content">
        <div class="divUser">
            <div id="userData"><div>Config Settings</div></div>
            <form id="userConfigForm"><input type="text" name="email" value="test@example.com" /></form>
        </div>
    </div>
</body>
</html>`;

            await setupModernProfilePage(page, { alternateProfile: true }, {
                url: 'https://www.shadertoy.com/profile/?show=config',
                html: configHtml
            });

            await expect(page.locator('body')).not.toHaveClass(/alternate-profile/);
            await expect(page.locator('.tiles-wrapper')).toHaveCount(0);
            await expect(page.locator('.toyPlugHeader')).toHaveCount(0);
            await expect(page.locator('#userData .formButtonSmall.formButton-extension')).toHaveCount(0);
            expect(pageErrors).toEqual([]);
        });

        test('non-shaders tab (?show=config) does not apply alternate-profile even when #divShaders is present or hidden', async({ page }) => {
            const pageErrors = [];
            page.on('pageerror', err => pageErrors.push(err.message));

            const hiddenShadersHtml = buildModernProfileHtml().replace(
                '<div id="divShaders">',
                '<div id="divShaders" style="display: none;">'
            );

            await setupModernProfilePage(page, { alternateProfile: true }, {
                url: 'https://www.shadertoy.com/profile/?show=config',
                html: hiddenShadersHtml
            });

            await expect(page.locator('body')).not.toHaveClass(/alternate-profile/);
            await expect(page.locator('.tiles-wrapper')).toHaveCount(0);
            await expect(page.locator('.toyPlugHeader')).toHaveCount(0);
            await expect(page.locator('#userData .formButtonSmall.formButton-extension')).toHaveCount(0);
            expect(pageErrors).toEqual([]);
        });

        test('other non-shaders tabs (?show=playlists) and /profile without #divShaders do not apply alternate-profile', async({ page }) => {
            const pageErrors = [];
            page.on('pageerror', err => pageErrors.push(err.message));

            await setupModernProfilePage(page, { alternateProfile: true }, {
                url: 'https://www.shadertoy.com/profile/?show=playlists',
                html: buildModernProfileHtml()
            });

            await expect(page.locator('body')).not.toHaveClass(/alternate-profile/);
            await expect(page.locator('.tiles-wrapper')).toHaveCount(0);
            await expect(page.locator('.toyPlugHeader')).toHaveCount(0);

            const noShadersHtml = `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head><title>Shadertoy Profile</title></head>
<body>
    <div id="header">
        <div id="headerBlock2">
            <a href="/browse">Browse</a>
        </div>
    </div>
    <div id="content">
        <div class="divUser"><div id="userData"><div>Overview</div></div></div>
    </div>
</body>
</html>`;

            await setupModernProfilePage(page, { alternateProfile: true }, {
                url: 'https://www.shadertoy.com/profile',
                html: noShadersHtml
            });

            await expect(page.locator('body')).not.toHaveClass(/alternate-profile/);
            await expect(page.locator('.tiles-wrapper')).toHaveCount(0);
            await expect(page.locator('.toyPlugHeader')).toHaveCount(0);
            expect(pageErrors).toEqual([]);
        });

        test('shaders tab with extra query params (?show=shaders&filter=blob) still activates TilesView', async({ page }) => {
            const pageErrors = [];
            page.on('pageerror', err => pageErrors.push(err.message));

            await setupModernProfilePage(page, { alternateProfile: true }, {
                url: 'https://www.shadertoy.com/profile/?show=shaders&filter=blob'
            });

            await expect(page.locator('body')).toHaveClass(/alternate-profile/);
            await expect(page.locator('.tiles-wrapper .shader-tile')).toHaveCount(3);
            await expect(page.locator('.toyPlugHeader')).toHaveCount(1);
            expect(pageErrors).toEqual([]);
        });

        test('recognizes pre-filtered and dynamically hidden shader rows (style, hidden, CSS class)', async({ page }) => {
            const pageErrors = [];
            page.on('pageerror', err => pageErrors.push(err.message));

            const filteredHtml = buildModernProfileHtml()
                .replace('</head>', '<style>.is-filtered-out { display: none; }</style></head>')
                .replace(
                    '<div class="shadersGridRow">\n                            <div class="shadersGridCell tableCellThumb"><a class="regular shaderThumbLink" href="/view/aaa111">',
                    '<div class="shadersGridRow" style="display: none;">\n                            <div class="shadersGridCell tableCellThumb"><a class="regular shaderThumbLink" href="/view/aaa111">'
                )
                .replace(
                    '<div class="shadersGridRow">\n                            <div class="shadersGridCell tableCellThumb"><a class="regular shaderThumbLink" href="/view/ccc333">',
                    '<div class="shadersGridRow" hidden>\n                            <div class="shadersGridCell tableCellThumb"><a class="regular shaderThumbLink" href="/view/ccc333">'
                );

            await setupModernProfilePage(page, { alternateProfile: true }, { html: filteredHtml });

            // Only Blob Trap (public + api) is visible initially
            await expect(page.locator('.tiles-wrapper .shader-tile')).toHaveCount(1);
            await expect(page.locator('.tiles-wrapper .shader-name')).toHaveText(['Blob Trap']);
            await expect(page.locator('.toyPlugHeader')).toHaveCount(1);
            await expect(page.locator('.toyPlugHeader a')).toHaveText(['Original part', 'public + api']);

            // Unhide first and third rows, hide second via CSS class
            await page.evaluate(() => {
                const rows = document.querySelectorAll('#divShaders .shadersGridBody .shadersGridRow');
                rows[0].style.display = '';
                rows[1].classList.add('is-filtered-out');
                rows[2].hidden = false;
            });

            await expect(page.locator('.tiles-wrapper .shader-tile')).toHaveCount(2);
            await expect(page.locator('.tiles-wrapper .shader-name')).toHaveText(['Morph Bl', 'Unlisted Study']);
            await expect(page.locator('.toyPlugHeader')).toHaveCount(1);
            await expect(page.locator('.toyPlugHeader a')).toHaveText(['Original part', 'private', 'unlisted']);

            // Hide all rows -> clears tiles and leaves only Original part in header
            await page.evaluate(() => {
                const rows = document.querySelectorAll('#divShaders .shadersGridBody .shadersGridRow');
                rows[0].style.display = 'none';
                rows[2].hidden = true;
            });

            await expect(page.locator('.tiles-wrapper .shader-tile')).toHaveCount(0);
            await expect(page.locator('.toyPlugHeader')).toHaveCount(1);
            await expect(page.locator('.toyPlugHeader a')).toHaveText(['Original part']);

            // Unhide all rows -> restores all 3 tiles and status links
            await page.evaluate(() => {
                const rows = document.querySelectorAll('#divShaders .shadersGridBody .shadersGridRow');
                rows[0].style.display = '';
                rows[1].classList.remove('is-filtered-out');
                rows[2].hidden = false;
            });

            await expect(page.locator('.tiles-wrapper .shader-tile')).toHaveCount(3);
            await expect(page.locator('.toyPlugHeader')).toHaveCount(1);
            await expect(page.locator('.toyPlugHeader a')).toHaveText(['Original part', 'private', 'public + api', 'unlisted']);
            expect(pageErrors).toEqual([]);
        });

        test('recognizes DOM removal and reordering of shader rows when filtering or sorting', async({ page }) => {
            const pageErrors = [];
            page.on('pageerror', err => pageErrors.push(err.message));

            const fourRowsHtml = buildModernProfileHtml().replace(
                '                    </div>\n                </div>\n            </div>',
                `                        <div class="shadersGridRow">
                            <div class="shadersGridCell tableCellThumb"><a class="regular shaderThumbLink" href="/view/ddd444"></a></div>
                            <div class="shadersGridCell"></div>
                            <div class="shadersGridCell tableCellName"><a class="regular" href="/view/ddd444">Zebra Tunnel</a></div>
                            <div class="shadersGridCell">2025-12-01</div>
                            <div class="shadersGridCell">2025-12-01</div>
                            <div class="shadersGridCell"></div>
                            <div class="shadersGridCell">5</div>
                            <div class="shadersGridCell">2</div>
                            <div class="shadersGridCell">0</div>
                            <div class="shadersGridCell">private</div>
                            <div class="shadersGridCell">CC-BY-NC-SA-4.0</div>
                            <div class="shadersGridCell shadersGridCellAction"></div>
                            <div class="shadersGridCell shadersGridCellAction"></div>
                        </div>
                    </div>
                </div>
            </div>`
            );

            await setupModernProfilePage(page, { alternateProfile: true }, { html: fourRowsHtml });

            await expect(page.locator('.tiles-wrapper ul.list.private .shader-name')).toHaveText(['Morph Bl', 'Zebra Tunnel']);

            // Reorder rows (move Zebra Tunnel before Morph Bl) and remove Unlisted Study
            await page.evaluate(() => {
                const body = document.querySelector('#divShaders .shadersGridBody');
                const rows = Array.from(body.querySelectorAll('.shadersGridRow'));
                body.removeChild(rows[2]); // Remove Unlisted Study
                body.insertBefore(rows[3], rows[0]); // Move Zebra Tunnel first
            });

            await expect(page.locator('.tiles-wrapper .shader-tile')).toHaveCount(3);
            await expect(page.locator('.tiles-wrapper ul.list.private .shader-name')).toHaveText(['Zebra Tunnel', 'Morph Bl']);
            await expect(page.locator('.tiles-wrapper ul.list.unlisted')).toHaveCount(0);
            await expect(page.locator('.toyPlugHeader')).toHaveCount(1);
            await expect(page.locator('.toyPlugHeader a')).toHaveText(['Original part', 'private', 'public + api']);
            expect(pageErrors).toEqual([]);
        });
    });
});
