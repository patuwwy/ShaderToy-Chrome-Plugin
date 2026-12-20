//
// By Dakotys
// https://github.com/Dakotys
//

(function shadertoyPluginParameters() {
    'use strict';

    let resolutionLockedByParams = false;
    let evaluatedThisTick = false;

    function getPassIdByType(type) {
        const st = window.gShaderToy;

        if (st && typeof st.getNumPasses === 'function' && typeof st.getPassType === 'function') {
            const numPasses = st.getNumPasses();
            for (let i = 0; i < numPasses; i++) {
                if (st.getPassType(i) === type) {
                    return i;
                }
            }
        }

        const passes = st && st.mEffect && st.mEffect.mPasses;
        if (Array.isArray(passes)) {
            for (let i = 0; i < passes.length; i++) {
                const pass = passes[i];
                const passType = pass && (typeof pass.GetType === 'function' ? pass.GetType() : pass.mType);
                if (passType === type) {
                    return i;
                }
            }
        }

        const tabImg = document.querySelector(`img[src='/img/${type}.png']`);
        if (tabImg && tabImg.parentNode && tabImg.parentNode.id) {
            const parsedId = Number.parseInt(tabImg.parentNode.id.replace(/^tab/, ''), 10);
            if (!Number.isNaN(parsedId)) {
                return parsedId;
            }
        }

        return -1;
    }

    function getPassContent(st, passId) {
        const pass = st && st.mPass && st.mPass[passId];

        if (pass) {
            if (pass.mDocs && typeof pass.mDocs.getValue === 'function') {
                return pass.mDocs.getValue();
            }
            if (pass.mState && pass.mState.doc && typeof pass.mState.doc.toString === 'function') {
                return pass.mState.doc.toString();
            }
            if (pass.mMonacoModel && typeof pass.mMonacoModel.getValue === 'function') {
                return pass.mMonacoModel.getValue();
            }
        }

        if (st && st.mEffect && typeof st.mEffect.GetCode === 'function') {
            try {
                const code = st.mEffect.GetCode(passId);
                if (typeof code === 'string') {
                    return code;
                }
            } catch (_ignore) {}
        }

        return '';
    }

    function getParameters() {
        const st = window.gShaderToy;
        const commonTabId = getPassIdByType('common');
        if (commonTabId === -1) {
            return {};
        }

        const content = getPassContent(st, commonTabId);
        if (!content) {
            return {};
        }

        // get parameters from content
        const match = content.match(
            /\/\*[\s]*shadertoy-plugin parameters[\s\S]*?\*\//
        ); // Match the parameters comment block

        if (!match) {
            return {};
        }

        const parametersString = match[0]
            .replace(/\/\*\s*shadertoy-plugin parameters\s*/, '') // Remove the comment marker at start and "shadertoy-plugin parameters" line
            .replace(/\*\//, '') // Remove the closing comment marker
            .trim();

        try {
            return JSON.parse(parametersString); // Parse the parameters string as JSON
        } catch (error) {
            console.error('Error parsing shader parameters:', error);
            console.error(parametersString);
            return {};
        }
    }

    function normalizeTextureSrc(textureUrl) {
        const trimmed = textureUrl.trim();
        const origin = window.location && window.location.origin;

        if (origin && origin !== 'null' && trimmed.startsWith(origin + '/media/')) {
            return trimmed.slice(origin.length);
        }

        return trimmed;
    }

    function applyTextures(st, textures) {
        if (!Array.isArray(textures) || !st || !st.mEffect) {
            return;
        }

        const mEffect = st.mEffect;
        const detectedImagePassId = getPassIdByType('image');
        const targetPassId = detectedImagePassId !== -1 ? detectedImagePassId : 0;
        let needsCompile = false;

        textures.forEach((texture, index) => {
            if (index < 0 || index >= 4 || typeof texture !== 'string' || !texture.trim()) {
                return;
            }

            const textureConfig = {
                mSrc: normalizeTextureSrc(texture),
                mType: 'texture',
                mID: 'ste' + String(index).padStart(3, '0'),
                mSampler: {
                    filter: 'mipmap',
                    wrap: 'repeat',
                    vflip: 'true',
                    srgb: 'false',
                    internal: 'byte',
                    anisotropy: 1
                }
            };

            let result = null;
            if (typeof mEffect.NewTexture === 'function') {
                result = mEffect.NewTexture(targetPassId, index, textureConfig);
            }

            if (!result || result.mFailed === true) {
                const passObj = mEffect.mPasses && mEffect.mPasses[targetPassId];
                if (passObj && typeof passObj.NewTexture === 'function') {
                    const isPaused = typeof mEffect.IsPaused === 'function' ? mEffect.IsPaused() : false;
                    const res = typeof mEffect.GetResolution === 'function'
                        ? mEffect.GetResolution()
                        : [mEffect.mXres || 0, mEffect.mYres || 0];
                    result = passObj.NewTexture(
                        index,
                        textureConfig,
                        mEffect.mBuffers || null,
                        null,
                        isPaused,
                        res[0] || 0,
                        res[1] || 0
                    );
                }
            }

            if (result && result.mNeedsShaderCompile) {
                needsCompile = true;
            }
        });

        if (needsCompile) {
            if (typeof mEffect.CompileSome === 'function') {
                try {
                    mEffect.CompileSome([targetPassId], false);
                } catch (_ignore) {}
            } else if (typeof mEffect.Compile === 'function') {
                try {
                    mEffect.Compile(false);
                } catch (_ignore) {}
            }
        }

        if (typeof mEffect.RequestFrame === 'function') {
            try {
                mEffect.RequestFrame();
            } catch (_ignore) {}
        }
    }

    function applyCanvas(st, canvasParams) {
        const mE = st && st.mEffect;

        if (!canvasParams) {
            if (resolutionLockedByParams && mE && typeof mE.LockResolution === 'function') {
                try {
                    mE.LockResolution(false);
                } catch (_ignore) {}
                resolutionLockedByParams = false;
            }
            return;
        }

        const canvas = document.getElementById('sViewport') ||
            document.getElementById('demogl') ||
            document.querySelector('.playerCanvas');
        if (!canvas) {
            return;
        }

        const xres = canvasParams.width;
        const yres = canvasParams.height;

        if (!Number.isInteger(xres) || !Number.isInteger(yres) || xres <= 0 || yres <= 0) {
            return;
        }

        const targetCanvas = (mE && mE.mCanvas) || (st && st.mCanvas) || canvas;
        if (!mE || !targetCanvas) {
            return;
        }

        const containerWidth = (canvas.parentElement && canvas.parentElement.clientWidth) || canvas.clientWidth;

        canvas.style.margin = 'auto';
        canvas.style.aspectRatio = `${xres}/${yres}`;
        canvas.style.height = 'auto';

        if (containerWidth && xres <= containerWidth) {
            canvas.style.width = `${xres}px`;
        } else {
            canvas.style.width = '100%';
        }

        if (typeof mE.LockResolution === 'function') {
            try {
                mE.LockResolution(true);
                resolutionLockedByParams = true;
            } catch (_ignore) {}
        }

        if (typeof mE.SetResolution === 'function') {
            try {
                mE.SetResolution(xres, yres);
            } catch (e) {
                console.warn('[ShaderToy Plugin] mEffect.SetResolution error:', e);
            }
        } else if (typeof mE.ResizeBuffers === 'function') {
            try {
                mE.ResizeBuffers(xres, yres);
            } catch (e) {
                console.warn('[ShaderToy Plugin] mEffect.ResizeBuffers error:', e);
            }
        } else if (typeof mE.Resize === 'function') {
            try {
                mE.Resize(xres, yres);
            } catch (e) {
                console.warn('[ShaderToy Plugin] mEffect.Resize error:', e);
            }
        } else if (typeof mE.SetSize === 'function') {
            try {
                mE.SetSize(xres, yres);
            } catch (e) {
                console.warn('[ShaderToy Plugin] mEffect.SetSize error:', e);
            }
        } else if (typeof st.resize === 'function') {
            try {
                st.resize(xres, yres);
            } catch (e) {
                console.warn('[ShaderToy Plugin] gShaderToy.resize error:', e);
            }
        }

        try {
            targetCanvas.setAttribute('width', xres);
            targetCanvas.setAttribute('height', yres);
            targetCanvas.width = xres;
            targetCanvas.height = yres;
            mE.mXres = xres;
            mE.mYres = yres;
        } catch (_ignore) {}

        if (typeof st.iSetResolution === 'function') {
            try {
                st.iSetResolution(xres, yres);
            } catch (_ignore) {}
        }

        if (typeof mE.RequestFrame === 'function') {
            try {
                mE.RequestFrame();
            } catch (_ignore) {}
        }
    }

    function evaluateParameters() {
        const st = window.gShaderToy;
        if (!st || !st.mEffect) {
            return;
        }

        const params = getParameters();

        if (params.textures) {
            applyTextures(st, params.textures);
        }

        applyCanvas(st, params.canvas);
    }

    function scheduleEvaluate() {
        if (evaluatedThisTick) {
            return;
        }
        evaluatedThisTick = true;
        setTimeout(() => {
            evaluatedThisTick = false;
        }, 0);
        evaluateParameters();
    }

    function isShaderToyReady() {
        const st = window.gShaderToy;
        if (!st || !st.mEffect) {
            return false;
        }
        if (st.mEffectReady === false) {
            return false;
        }
        if (typeof st.mState === 'number' && st.mState !== 1) {
            return false;
        }
        const hasPassDocs = Array.isArray(st.mPass) && st.mPass.length > 0;
        const hasEffectPasses = Array.isArray(st.mEffect.mPasses) && st.mEffect.mPasses.length > 0;
        return hasPassDocs || hasEffectPasses;
    }

    function bindSetShaderFromEditor(st) {
        if (!st) {
            return;
        }

        const target = (
            !Object.prototype.hasOwnProperty.call(st, 'SetShaderFromEditor') &&
            window.ShaderToy &&
            window.ShaderToy.prototype &&
            typeof window.ShaderToy.prototype.SetShaderFromEditor === 'function'
        )
            ? window.ShaderToy.prototype
            : st;

        if (typeof target.SetShaderFromEditor !== 'function' || target.SetShaderFromEditor.__steParamsWrapped) {
            return;
        }

        const origSetShaderFromEditor = target.SetShaderFromEditor;
        const wrapped = function() {
            const result = origSetShaderFromEditor.apply(this, arguments);
            scheduleEvaluate();
            return result;
        };
        wrapped.__steParamsWrapped = true;
        target.SetShaderFromEditor = wrapped;
    }

    let readyAttempts = 0;
    const maxReadyAttempts = 50;

    function waitForReadyAndEvaluate() {
        if (isShaderToyReady()) {
            bindSetShaderFromEditor(window.gShaderToy);
            scheduleEvaluate();
            return;
        }

        if (readyAttempts < maxReadyAttempts) {
            readyAttempts += 1;
            setTimeout(waitForReadyAndEvaluate, 150);
        }
    }

    // Evaluate parameters once Shadertoy finishes loading
    setTimeout(waitForReadyAndEvaluate, 150);

    // Refresh parameters on compile button click
    const compileButton = document.getElementById('sCompile') || document.getElementById('compileButton');
    if (compileButton) {
        compileButton.addEventListener('click', () => {
            bindSetShaderFromEditor(window.gShaderToy);
            scheduleEvaluate();
        });
    }
})();
