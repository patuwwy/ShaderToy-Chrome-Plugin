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

        await page.route('**/media/shaders/**', route => {
            route.fulfill({
                status: 200,
                contentType: 'image/jpeg',
                body: Buffer.from('')
            });
        });

        await page.route('https://www.shadertoy.com/profile*', async route => {
            await route.fulfill({
                status: 200,
                contentType: 'text/html',
                body: `<!DOCTYPE html>
<html>
<head><title>ShaderToy Profile</title></head>
<body>
<div id="userData">User</div>
<div id="divShaders">
    <table>
        <thead>
            <tr>
                <td></td><td></td><td>⇕ Name</td><td>⇕ Created</td><td>⇕ Status</td><td>⇕ License</td><td>Options</td><td>Options</td>
            </tr>
        </thead>
        <tbody>
            <tr>
                <td></td><td><a href="/view/lic1">Licensed Shader</a></td><td><a href="/view/lic1">Licensed Shader</a></td><td>2026-12-01</td><td>private</td><td>CC-BY-NC-SA-4.0</td><td>Delete</td><td>Export</td>
            </tr>
        </tbody>
    </table>
</div>
<script>
    window.localStorage.setItem('STE-state', JSON.stringify({ alternateProfile: true }));
</script>
<script>${require('fs').readFileSync(require('path').resolve(__dirname, '../app/shadertoy-plugin-profile.js'), 'utf8')}</script>
</body>
</html>`
            });
        });

        await page.goto('https://www.shadertoy.com/profile');
        await expect(page.locator('.tiles-wrapper ul.list.private li.shader')).toHaveCount(1);
        await expect(page.locator('.tiles-wrapper ul.list[data-status="CC-BY-NC-SA-4.0"]')).toHaveCount(0);
        expect(pageErrors).toEqual([]);
    });
});
