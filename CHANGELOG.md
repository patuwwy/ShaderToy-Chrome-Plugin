## ShaderToy extension changelog (major changes only):

- 0.16.12 (20-12-2026)
    - Fix new shader submission (`/new`) and shader saving (`/view/*`) hanging when Monaco is loaded: forward all arguments (including the 3rd completion callback) in `ShaderToy.prototype.SetShaderFromEditor` (plus `KillPass`, `ChangePass`, and `SetErrors`), sync Monaco edits and end active inline widget live edits in `ShaderToy.prototype.Save`, and wrap `ShaderToy.prototype.SetShaderFromEditor` in `shadertoy-plugin-parameters.js` when not an own property.

- 0.16.11 (19-12-2026)
    - Fix Custom Parameters (`shadertoy-plugin-parameters.js`) on modern Shadertoy.com:
        - Normalize same-origin `/media/...` URLs with 6-character `mID` for `mEffect.NewTexture` and fall back to `mEffect.mPasses[passId].NewTexture` for external CORS and Base64 `data:` texture URIs blocked by Shadertoy's `isAllowedNewTextureInput` check, triggering pass recompilation and redraw when needed.
        - Support closure-based `mEffect` without `mEffect.mCanvas` or `ResizeBuffers` for custom `canvas` resolution via `mEffect.LockResolution(true)` and `mEffect.SetResolution(w, h)` without dispatching `window` `resize`.
        - Wait for async Shadertoy readiness (`mState === 1`, `mEffectReady !== false`) on load and re-evaluate parameters on `Alt+Enter` (`SetShaderFromEditor`).

- 0.16.10 (14-12-2026)
    - Scope profile page enhancements (`TilesView`, `SortableShaderList`, `ShaderDownload`) strictly to the shaders tab (`/profile/?show=shaders`) so other profile tabs like `/profile/?show=config` are no longer overridden.
    - Sync alternate profile tiles view (`TilesView`) with filtered, hidden, removed, or reordered shader rows on `/profile/?show=shaders`.

- 0.16.9 (14-12-2026)
    - Add inline editor widgets support in the Monaco Editor (`/*color*/`, `/*color transform=gamma|srgb*/`, `/*slider*/`, `/*slider min=... max=...*/`, and `/*checkbox*/`), including a custom HSV/RGB/Hex color picker popup with color-space transforms, single-undo gesture commits, and zero-recompile live uniform updates via Shadertoy's `mEffect` live-uniform API.

- 0.16.8 (13-12-2026)
    - Fix `Alt + Left/Right` tab skipping in the regular editor ([Issue #243](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/243)) by scoping Monaco `addAction()` keybindings to `editorTextFocus`, guarding `run()` with `isMonacoSelected()`, and stopping propagation on `.monaco-editor` keydown.

- 0.16.7 (12-12-2026)
    - Fix **Paint calls** (`#ste-renderSpeed`) on closure-based `mEffect` when `RequestAnimationFrame` is absent by running `N - 1` extra `mEffect.Paint()` calls per animation frame.

- 0.16.6 (11-12-2026)
    - Fix missing plugin controls and console errors caused by Shadertoy.com's DOM/CSS refactor ([Issue #245](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/245)).
    - Update selectors across core, add-ons (Parameters, Monaco, BBCode), `RecentShaders`, CSS, and theme detection (`data-theme`) to support Shadertoy's updated IDs/classes (`.blockPlayer`, `.blockEditor`, `#sPlayer`, `#sViewport`, `#sTime`, `#sFramerate`, `#sPause`, `#sTitle`, `#sTags`, `#sDescription`, `#sCompile`, `#sCommentText`, and `#sPlayer + div` layout) with backwards-compatible fallbacks.
    - Fix `/profile/?show=shaders` (`TilesView` alternate tiles view and `DOWNLOAD ALL SHADERS`) for Shadertoy's migration from `<table>` to CSS Grid (`#shadersTable.shadersGrid`).

- 0.16.5 (08-12-2026)
    - Fix **Paint calls** (`#ste-renderSpeed`) regression in multi-pass shaders introduced in `0.16.1` ([Issue #244](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/244)).
    - **Paint calls flow**: Hooks `mEffect.RequestAnimationFrame` so each animation frame runs the normal pass once followed by `N - 1` full `mEffect.Paint()` cycles while playing, preserving full multi-pass execution order, buffer ping-ponging, and `iFrame` increments (restores original `RequestAnimationFrame` when set back to `1`).

- 0.16.4 (07-12-2026)
    - Add extension on/off toggle (`Extension enabled`) in popup and widen popup layout so Ko-fi/PayPal badges fit on one line.
    - Fix `Alt + Left/Right` tab switching skipping a tab in the regular editor by guarding the Monaco shortcut with `isMonacoSelected()` ([Issue #243](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/243)).
    - Guard `getParameters()` in `shadertoy-plugin-parameters.js` when `mPass[commonTabId].mDocs` is unavailable.

- 0.16.3 (05-12-2026)
    - Support Shadertoy's migration to CodeMirror 6 (`mPass[i].mState` and `EditorView`) in the Monaco add-on and `f_display_editor` (`#editor .cm-editor`), including `mDirty` sync for compilation.
    - Guard legacy global `CodeMirror` references in `shadertoy-plugin-codemirror.js` and `shadertoy-plugin-bbcode.js` when CodeMirror 5 is absent.
    - Fix Fork (`ShaderDuplicator`) and JSON Import compilation on `/new` by waiting for `mState === 1`, calling `CompileLoaded()` after `Load()`, and restoring metadata (`mInfo`, `#shaderTitle`, `#shaderDescription`, `#shaderTags`).

- 0.16.2 (03-12-2026)
    - Fix profile page `TilesView` grouping by detecting the `Status` column dynamically instead of assuming a fixed offset from the end (fixes grouping by License such as `CC-BY-NC-SA-4.0` / `MIT` after Shadertoy added the License column).
    - Escape tile status CSS selectors with `CSS.escape()` in `ShaderTile.createHTML()` to prevent `SyntaxError` on statuses containing dots or special characters.

- 0.16.1 (01-12-2026)
    - Fix **Paint calls** (`#ste-renderSpeed`) multiplier for Shadertoy's closure-based `Effect` loop by wrapping `mEffect.mPasses[i].Paint` directly (with fallback to `mEffect.Paint` / `Effect.prototype.Paint`).

- 0.16.0 (01-12-2026)
    - Adapt extension to upstream Shadertoy.com architecture changes that moved `gShaderToy`, `ShaderToy`, `gShaderID`, `gThemeName`, and `iLoadShader` out of global `window` scope into closure-scoped inline IIFEs.
    - Add `document_start` MAIN-world preload bridge (`shadertoy-preload.js`) to intercept Shadertoy's watch controller bootstrap (`initWatchCapture`) and restore `window.ShaderToy`, `window.gShaderToy`, `window.gShaderID`, `window.gThemeName`, and `window.iLoadShader` across Chrome and Firefox.
    - Update `MouseUniforms`, shader import, and `ShaderDuplicator` (Fork) for Shadertoy's updated `Effect.SetMouse()` and async `Load()` APIs, and guard direct global accesses across core and add-on modules.

- 0.15.13 (28-11-2026)
    - Fix time slider scrubbing, time loop wrap-around, and video recording time updates for Shadertoy's updated closure-based `Effect` API (`mEffect.SetTime()` and getter-only `mTf`) ([Issue #241](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/241)).
    - Fix GPU pass render timings (`RenderMeters`) for factory-based `EffectPass` objects without `EffectPass.prototype.Paint`, using per-pass `Paint` wrapping and `GetType()`/`GetName()`/`GetInputs()` accessors ([Issue #241](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/241)).
    - Update Monaco channel sampler detection to support `GetInputs()` on modern `EffectPass` instances.

- 0.15.12 (15-11-2026)
    - Add pass tab switching shortcuts (`Alt + Left/Right` and macOS `Cmd + Alt + Left/Right`) to the Monaco editor ([Issue #240](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/240)).
    - Trigger frame redraw (`mEffect.RequestFrame()`) on canvas resolution changes and fullscreen transitions while paused without altering pause state.

- 0.15.11 (14-11-2026)
    - Fix timeline slider scrubbing and playback synchronization by introducing a safe `getShaderToy()` accessor and ensuring `window.gShaderToy` binding.
    - Accurately trigger canvas frame redraws (`mEffect.RequestFrame()` and `mTime`) when scrubbing or stepping time while paused.
    - Fix timeline slider track click and change handling.

- 0.15.10 (13-11-2026)
    - Fix timeline slider randomly toggling play/pause and standing still during playback ([Issue #239](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/239)).
    - Guard shader resolution and buffer resizing (`mE.ResizeBuffers`) against missing methods and exceptions.
    - Respect time loop range during video recording by looping virtual time seamlessly between min and max bounds.
    - Prevent timeline slider loop end value from being continuously overwritten by playback time.
    - Increase timeline slider and loop boundary precision to 0.01s (`parseFloat`), allowing fine sub-second adjustments.
    - Add frame-by-frame timeline scrubbing with Arrow keys (1 frame at 60fps / ~16.67ms; hold Shift to step by 1s).

- 0.15.9 (29-10-2026)
    - Revert new ui form controls. Back to not distracting styles.

- 0.15.8 (25-10-2026)
    - Redesign extension controls and overlays to seamlessly match Shadertoy's native design language with full Dark and Classic (light) theme support
      ([Issue #235](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/235)).
    - Add dynamic Light Theme (`vs`) support for Monaco editor when Shadertoy is in Classic theme.
    - Fix vertical alignment and centering of the 'Open recent...' button in the header bar.
    - Fix pass tab switching stealing focus and overwriting CodeMirror editor code with stale Monaco cache
      ([Issue #234](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/234)).
    - Synchronize editor selection state across Monaco and EditPage instances.
    - Scope Monaco keyboard shortcuts strictly to the Monaco editor DOM element.

- 0.15.7 (21-10-2026)
    - Add canvas pixel color picker button (EyeDropper API) next to render meters toggle (Chrome/Edge only).
      [Issue #4](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/4)
    - Trigger shader compilation on Alt+Enter in Monaco Editor, save with Ctrl+s.

- 0.15.6 (13-10-2026)
    - Fix Monaco Editor live validation channel sampler types (support CubeMap `samplerCube` and 3D textures) preventing false-positive dimension mismatch
      errors on CubeMap sampling.
    - Improve Monaco Editor compilation error range highlighting for assignment mismatches and operator errors.
    - Replace broken remote iframe in extension popup with a high-performance animated CSS plasma shader effect and modern glassmorphic UI.
    - Rename Monaco editor tab label from `VScode (Monaco) Editor` to `Monaco` and add a dedicated `?` modal button displaying comprehensive keyboard shortcuts
      and newly added editor features.
    - Add 10th anniversary extension icons (active and inactive states).
    - Redesign extension controls bar with modern glassmorphic theme, custom styled dropdowns, and mouse wheel stepping on time range inputs.
    - Update native `#myTime` and timeline slider synchronously during deterministic frame-by-frame video recording.
    - Fix alignment, centering, and sizing of editor switch tabs and controls expand trigger.
    - Sort render meters passes alphabetically for stable, flicker-free performance tracking.
    - Fix recent shaders dropdown z-index layering and add custom dark glassmorphic scrollbar.

- 0.15.5 (11-10-2026)
    - Fix broken video recording and uninitialized MediaRecorder runtime errors. [Issue #153](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/153)
    - Add deterministic frame-accurate offline video recording with selectable framerates (50, 60, 120, 144, 240 fps) powered by WebCodecs `VideoEncoder` and
      `WebMMuxer`: video frames wait synchronously for GPU render passes, guaranteeing perfectly smooth animation output even on heavy shaders.
    - Update recording controls in toolbar: red REC circle button with toggle state, adjacent FPS dropdown selector, player HUD counter, and `Alt + Shift + R`
      shortcut.

- 0.15.4 (11-10-2026)
    - Add Monaco Editor GLSL Go to Definition and Symbol Outline: `F12` and `Ctrl+Click` jump to definition for user-defined functions, structs, `#define`
      macros, and variables, plus Quick Open symbol navigation (`Ctrl+Shift+O`).

- 0.15.3 (11-10-2026)
    - Improve Monaco Editor compilation error diagnostics and live validation: on-the-fly background shader syntax and type checking while typing (debounced),
      accurate line mapping, token-level error squiggles for undeclared identifiers and types, and per-error message tooltips in Monaco markers.

- 0.15.2 (11-10-2026)
    - Add Monaco Editor GLSL Signature Help (parameter hints): displays active function signature, parameter positions, and overloads when typing `(` or `,` for
      GLSL built-in functions and vector/matrix constructors.

- 0.15.1 (11-10-2026)
    - Add Monaco Editor GLSL hover documentation: hover signatures, mathematical formulas, and descriptions for built-in functions, ShaderToy uniforms, data
      types, and vector swizzles.

- 0.15.0 (11-10-2026)
    - Add Monaco Editor GLSL IntelliSense support: autocomplete for GLSL built-in functions, keywords, data types, ShaderToy uniforms, and pixel shader
      snippets.

- 0.14.294 (11-10-2026)
    - Add playback time seeking support for Sound pass shaders: synchronizes generated audio buffer playback with the time slider and keyboard time controls
      without recompiling the shader. [Issue #180](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/180)
    - Fix Monaco Editor switching runtime error (`o_editor_monaco is not defined`).
    - Fix Monaco Editor assets path and include `codicon.ttf` in `web_accessible_resources`.

- 0.14.293 (07-10-2026)
    - Add ESLint configuration with linting steps in build script and CI workflow.
    - Fix Monaco assets CSS path and improve initialization reliability in content script.
    - Split and isolate store publish workflows (Firefox, Chrome, Microsoft Edge) and decouple GitHub release from store publishing.
    - Fix Firefox extension ID validation during add-on submission.

- 0.14.291 (20-05-2026)
    - Fix editor synchronization regressions: prevent tab-switch resets in original editor mode and keep Monaco/Original editor changes synchronized (including
      Monaco tab switching without losing unsaved edits). [Issue #229](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/229)

- 0.14.290 (28-04-2026)
    - Fix remaining redo shortcut regression in the shader editor by improving Ctrl/Cmd detection and CodeMirror focus checks across keyboard layouts.
      [Issue #168](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/168)

- 0.14.289 (28-04-2026)
    - Add a confirmation prompt before Fork when the current shader has unsaved changes, with guidance to save first or use "Save as new draft".
      [Issue #59](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/59)

- 0.14.288 (28-04-2026)
    - Fix time range input values being floored to integers when validating decimal values (e.g. 3.1, 3.2). Changed `parseInt` to `parseFloat` in time range
      handlers to preserve decimal places. [Issue #161](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/161)

- 0.14.287 (28-04-2026)
    - Fix profile page console error from unsafe state parsing (`JSON.parse` on non-string fallback) that could break profile enhancements.
      [Issue #152](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/152)

- 0.14.285 (28-04-2026)
    - Add dedicated undo/redo history for comment textarea to prevent Ctrl/Cmd+Z from crossing into Monaco/CodeMirror history after mixed typing.
      [Issue #168](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/168)

- 0.14.284 (28-04-2026)
    - Fix code editor undo/redo shortcuts being mixed with browser history (e.g. chat input), by forcing Ctrl/Cmd+Z and redo shortcuts to stay in the shader
      editor. [Issue #168](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/168)

- 0.14.283 (28-04-2026)
    - Improve Cloudflare challenge detection (localized title, challenge platform and Turnstile markers) so plugin scripts are not injected during verification
      on shader URLs. [Issue #215](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/215)

- 0.14.281 (28-04-2026)
    - Fix Monaco editor buffer tabs losing unsaved text after switching tabs. [Issue #218](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/218)

- 0.14.280 (27-04-2026)
    - Fix popup background not loading on some browsers (fallback background + safer embed handling).
      [Issue #217](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/217)

- 0.14.272 (11-01-2025)
    - Canvas size can be set with custom parameters object in common tab. [See documentation](./docs/custom-params.md)

- 0.14.266 (02-10-2024)
    - Resoulution can be multiplied (alt + shift + 1...9)

- 0.14.260 (18-05-2024)
    - Custom params (by [Dakotys](https://github.com/Dakotys)) [see docs](./docs/custom-params.md)

- 0.14.254 (28-08-2023)
    - Compilation errors in Monaco Editor
    - Zoomable Monaco Editor

- 0.14.250 (28-06-2023)
    - Monaco code editor added (see [Issue #](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/164))

- 0.14.257
    - Temporary remove monaco editor

- 0.14.254 (28-08-2023)
    - Compilation errors in Monaco Editor
    - Zoomable Monaco Editor

- 0.14.250 (28-06-2023)
    - Monaco code editor added (see [Issue #](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/164))

- 0.13.247 (22-02-2022)
    - Fix marking shader as owned.

- 0.13.215 (30-11-2020)
    - Add code completion and color picker extentions to code editor

- 0.13.201 (28-11-2020)
    - Temporary fix for resoultion decrease. (doesn't change resolution when entering fullscreen)

- 0.13.200
    - Fix for render timers

- 0.13.190 (10-10-2019)
    - Firefox compatibility fix - **alternative profile page and render mode now works in Firefox**.

- 0.13.184 (08-10-2019)
    - **GPU render timers** based on
      [shadertoy_gpu_timing.user.js](https://github.com/andrei-drexler/shadertoy-userscripts/blob/master/shadertoy_gpu_timing.user.js).
    - Layout fixes + icons.

- 0.12.174 (04-10-2019)
    - Fix iMouse sliders appearance on firefox.

- 0.12.172 (01-10-2019)
    - Hot fixes for ShaderToy layout update.

- 0.12.170 (08-09-2019)
    - Show shader screenshot.

- 0.12.157 (06-09-2019)
    - Reorganize buttons in shader controls.

- 0.12.154 (01-08-2019)
    - Change versioning strategy (Last number is commit number now).
    - Remove resolution info (it has been added to ShaderToy!).
    - Update README.

- 0.12.0 (01-08-2019)
    - Continuous Delivery (Auto publish to Chrome Store, Auto release on GitHub).

- 0.12.0 (12-04-2019)
    - Recent shaders.
    - Fix displayed shaders count when exporting all.

- 0.11.0 (08-04-2019)
    - Updated controls section appearance.
    - Show resolution in control section.
    - Fixed render multiplier.
    - Moved loop switch from popup to control section.

- 0.10.0 (13-03-2019)
    - Render multiplier (calls draw multiple times).

- 0.9.17 (26-05-2018)
    - Display current canvas resolution on FPS hover.
    - Fix auto-links.

- 0.9.13 (18-Feb-2018)
    - Popup background changed.

- 0.9.12 (11-Feb-2018)
    - **First release for Firefox.**
    - Multi-language alterative profile page support.
    - Fix for confirmation dialog (on profile page) Now it appear on window's center when alternative profile page is active.

- 0.9.11
    - **Export to ZIP** by [Chris White cxw42](https://github.com/cxw42)

- 0.9.10 (10-Jan-2018)
    - Alternative Profile page hot fix.

- 0.9.8 (27-Nov-2017)
    - [issue#40](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/40)
    - [issue#41](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/41)

- 0.9.7 (24-Nov-2017)
    - Forked shader's banner. [issue#40](https://github.com/patuwwy/ShaderToy-Chrome-Plugin/issues/40)

- 0.9.6 (10-Nov-2017)
    - Fix for 'draft' -> 'unlisted' change.
    - Key bindings change.

- 0.9.5 (20-Oct-2017)
    - Fixed font color for auto-links.
    - Fixed shader titles on tiles.

- 0.9.4 (7-Oct-2017)
    - Make links for URLs if not inserted with BBCode in description and comments.

- 0.9.3 (6-Oct-2017)
    - Foldable controls.
    - Extension's buttons colorized.

- 0.9.2 (2-Sep-2017 at Riverwash party)
    - **Clone any shader**.

- 0.9.1 (13-Aug-2017)
    - Removed shader preview in shaders list on profile page. (Provided natively in ShaderToy now).
    - Removed "tabs" permission (browser history).

- 0.9.0 (06-Aug-2017)
    - **Export/Import shader** (JSON) by [movAX13h](http://blog.thrill-project.com/)
    - Backup all user's shaders (JSON) by [movAX13h](http://blog.thrill-project.com/)
    - Bigger shaders list on Profile page.
    - Redirect to login page when user visit own profile but is not logged anymore.
    - Code style clean up.

- 0.8.4 (04-Aug-2017)
    - Rewind/Forward with arrow keys when shader is active.
    - Removed shaders sorting on Profile page (Sorting is provided natively in ShaderToy now).
    - Minor fixes.

- 0.8.3
    - On/Off record with CTRL + SHIFT + R (for fullscreen).
    - Fixed taking screenshot.

- 0.8.2
    - Clean up.

- 0.8.1
    - Dark theme removed. Dark theme has been implemented in ShaderToy.

- 0.8.0
    - **Alternative profile page - new shaders list**.
    - New shaders list option added to extension's popup.
    - Code structure changed. Dedicated JS module for profile page.

- 0.7.7
    - Cloned shader is saved as draft.
    - Dark theme dialog buttons colors fixed.

- 0.7.6
    - Loop switch fix.

- 0.7.5
    - Correct value for iFrame uniform.

- 0.7.4
    - Confirm shader cloning when original shader has not been saved.

- 0.7.2
    - Cloning own shaders. No more copying uniforms and passes by hand.
    - Images for Github preview removed. One image added.

- 0.7.1
    - Time looping.

- 0.7.0
    - HQ Screenshot
    - Code cleanup
    - Minor style changes

- 0.6.3
    - Dark theme updated.
    - Shaders preview on profile page updated.

- 0.6.2
    - iMouse uniform sliders fix for paused state.
    - Sliders initial value.
    - Change in extension popup appearance.
    - Dark theme update.

- 0.6.0 iMouse uniform sliders.

- 0.5.1 Minor changes. Nothing new. Mostly code styling.

- 0.5.0 Added preview images on profile page.

- 0.4.1
    - Changed key bindings.
    - Changes in popup (show version, ui).
    - Removed Google Analytics (can not manage how to make it work ;)
    - Removed open github page when updated.

- 0.4.0 Timebar added.

- 0.3.3
    - Take screenshot in current resolution.
    - Fullscreen edit mode key changed to SHIFT + SPACE.
    - Google Analytics added.
    - Moved preview screens to screenshots folder.

- 0.3.2
    - CSS fix for showing user picture on [Profile page](https://www.shadertoy.com/profile) (both themes).
    - Extension opens changelog on update/first install.

- 0.3.1
    - Exclude running extension on login page.
    - Added Chrome rendering mode select.

- **0.3.0**
    - Refactoring.
    - Switchable dark theme.
    - Extension styling.
    - Dark theme fixes.

- 0.2.5
    - Show plugin popup only when on Shadertoy.com.

- 0.2.3
    - Added sort shaders by views/likes/comments on "My profile" page.

- 0.2.2
    - Moved to Git.

- 0.2.1
    - Code comments added.

- 0.2.0
    - Basic implementation of fullscreen edit.

- 0.1.1
    - Added pause/restart time in fullscreen mode.

- 0.1.0
    - Added basic **dark theme**.

- 0.0.1
    - Change resolution by keys 1...9.
