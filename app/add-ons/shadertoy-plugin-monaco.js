(function shadertoyPluginMonaco() {
    'use strict';

    var STATE_STORAGE_KEY = 'STE-state';

    var ToyPlugMonaco = {
        state: {},
        o_editor_monaco: null,
        b_glsl_language_registered: false,
        b_monaco_initialized: false,
        n_live_debounce_ms: 800,
        b_live_validation_throttled: false,
        o_view_states: {},

        init: function() {
            var self = this;
            this.state = JSON.parse(window.localStorage.getItem(STATE_STORAGE_KEY) || '{}');
            this.o_view_states = {};

            var monacoAssetsListener = function(event) {
                if (event.source !== window) return;
                if (event.data && event.data.type === 'MonacoAssetsData') {
                    self.loadMonacoEditor(event.data.cfg);
                }
            };

            window.addEventListener('message', monacoAssetsListener);
            window.postMessage({ type: 'RequestMonacoAssetsData' }, '*');
        },

        isMonacoSelected: function() {
            if (window.ToyPlug && window.ToyPlug.editPage && window.ToyPlug.editPage.state && typeof window.ToyPlug.editPage.state.monaco === 'boolean') {
                return window.ToyPlug.editPage.state.monaco;
            }
            if (this.state && typeof this.state.monaco === 'boolean') {
                return this.state.monaco;
            }
            try {
                var o_stored = JSON.parse(window.localStorage.getItem(STATE_STORAGE_KEY) || '{}');
                return !!(o_stored && o_stored.monaco === true);
            } catch (ignore) {
                return false;
            }
        },

        getPassDocText: function(n_id) {
            var st = window.gShaderToy;
            if (!st || !st.mPass || !st.mPass[n_id]) {
                return '';
            }
            var o_pass = st.mPass[n_id];
            if (o_pass.mDocs && typeof o_pass.mDocs.getValue === 'function') {
                return o_pass.mDocs.getValue();
            }
            if (
                n_id === st.mActiveDoc &&
                st.mCodeEditor &&
                st.mCodeEditor.state &&
                st.mCodeEditor.state.doc &&
                typeof st.mCodeEditor.state.doc.toString === 'function'
            ) {
                return st.mCodeEditor.state.doc.toString();
            }
            if (o_pass.mState && o_pass.mState.doc && typeof o_pass.mState.doc.toString === 'function') {
                return o_pass.mState.doc.toString();
            }
            return '';
        },

        setPassDocText: function(n_pass_id, s_code) {
            var st = window.gShaderToy;
            if (!st || !st.mPass || !st.mPass[n_pass_id]) {
                return;
            }
            var o_pass = st.mPass[n_pass_id];
            if (o_pass.mDocs && typeof o_pass.mDocs.getValue === 'function') {
                if (o_pass.mDocs.getValue() !== s_code) {
                    o_pass.mDocs.setValue(s_code);
                    st.mNeedsSave = true;
                }
                if (st.mActiveDoc === n_pass_id && st.mCodeEditor && st.mCodeEditor.getValue && st.mCodeEditor.setValue) {
                    if (st.mCodeEditor.getValue() !== s_code) {
                        st.mCodeEditor.setValue(s_code);
                    }
                }
                return;
            }

            if (
                st.mActiveDoc === n_pass_id &&
                st.mCodeEditor &&
                st.mCodeEditor.state &&
                st.mCodeEditor.state.doc &&
                typeof st.mCodeEditor.dispatch === 'function'
            ) {
                var s_cur = st.mCodeEditor.state.doc.toString();
                if (s_cur !== s_code) {
                    st.mCodeEditor.dispatch({
                        changes: { from: 0, to: s_cur.length, insert: s_code }
                    });
                    o_pass.mState = st.mCodeEditor.state;
                    o_pass.mDirty = true;
                    st.mNeedsSave = true;
                }
            } else if (o_pass.mState && o_pass.mState.doc && typeof o_pass.mState.update === 'function') {
                var s_state_cur = o_pass.mState.doc.toString();
                if (s_state_cur !== s_code) {
                    o_pass.mState = o_pass.mState.update({
                        changes: { from: 0, to: s_state_cur.length, insert: s_code }
                    }).state;
                    o_pass.mDirty = true;
                    st.mNeedsSave = true;
                }
            }
        },

        getOrCreateModelForPass: function(n_id) {
            if (!window.gShaderToy || !window.gShaderToy.mPass || !window.gShaderToy.mPass[n_id]) {
                return null;
            }

            var o_pass = window.gShaderToy.mPass[n_id];
            if (o_pass.mMonacoModel && !o_pass.mMonacoModel.isDisposed()) {
                return o_pass.mMonacoModel;
            }

            var s_initial_code = this.getPassDocText(n_id);

            var uri = window.monaco.Uri.parse('inmemory://shadertoy/pass_' + n_id + '.glsl');
            var existingModel = window.monaco.editor.getModel(uri);
            if (existingModel && !existingModel.isDisposed()) {
                existingModel.dispose();
            }

            var o_model = window.monaco.editor.createModel(s_initial_code, 'glsl', uri);
            o_pass.mMonacoModel = o_model;

            var self = this;
            o_model.onDidChangeContent(function() {
                self.syncPassFromModel(n_id, o_model);
            });

            return o_model;
        },

        syncPassFromModel: function(n_pass_id, o_model) {
            if (!this.isMonacoSelected() || !window.gShaderToy || !window.gShaderToy.mPass || !window.gShaderToy.mPass[n_pass_id]) {
                return;
            }

            this.setPassDocText(n_pass_id, o_model.getValue());
        },

        syncPassDocToMonacoModel: function(n_pass_id) {
            if (!window.gShaderToy || !window.gShaderToy.mPass || !window.gShaderToy.mPass[n_pass_id]) {
                return;
            }

            var o_pass = window.gShaderToy.mPass[n_pass_id];
            var o_model = o_pass.mMonacoModel;
            if (o_model && !o_model.isDisposed()) {
                var s_code = this.getPassDocText(n_pass_id);
                if (o_model.getValue() !== s_code) {
                    o_model.setValue(s_code);
                }
            }
        },

        syncMonacoToActiveDoc: function() {
            if (!this.isMonacoSelected() || !this.o_editor_monaco || !window.gShaderToy) {
                return;
            }
            var n_active_id = window.gShaderToy.mActiveDoc;
            var o_model = this.o_editor_monaco.getModel();
            if (o_model) {
                this.syncPassFromModel(n_active_id, o_model);
            }
        },

        forceSyncMonacoToActiveDoc: function() {
            if (!this.isMonacoSelected() || !this.o_editor_monaco || !window.gShaderToy) {
                return;
            }
            var n_active_id = window.gShaderToy.mActiveDoc;
            var o_model = this.o_editor_monaco.getModel();
            if (o_model) {
                this.syncPassFromModel(n_active_id, o_model);
            }
        },

        syncActiveDocToMonaco: function() {
            if (!this.o_editor_monaco || !window.gShaderToy || !window.gShaderToy.mPass) {
                return;
            }

            var n_active_id = window.gShaderToy.mActiveDoc;
            var o_target_model = this.getOrCreateModelForPass(n_active_id);
            if (!o_target_model) {
                return;
            }

            this.syncPassDocToMonacoModel(n_active_id);

            if (this.o_editor_monaco.getModel() !== o_target_model) {
                this.o_editor_monaco.setModel(o_target_model);
                if (this.o_view_states && this.o_view_states[n_active_id]) {
                    this.o_editor_monaco.restoreViewState(this.o_view_states[n_active_id]);
                }
            }
        },

        compileShader: function() {
            var b_was_live = false;
            if (this.isMonacoSelected()) {
                if (this.inlineWidgets && typeof this.inlineWidgets.isLiveEditActive === 'function' && this.inlineWidgets.isLiveEditActive()) {
                    this.inlineWidgets.cancelLiveEdit();
                    b_was_live = true;
                }
                this.forceSyncMonacoToActiveDoc();
                if (
                    window.gShaderToy &&
                    window.gShaderToy.mPass &&
                    window.gShaderToy.mPass[window.gShaderToy.mActiveDoc]
                ) {
                    window.gShaderToy.mPass[window.gShaderToy.mActiveDoc].mDirty = true;
                }
            }
            if (window.gShaderToy && typeof window.gShaderToy.SetShaderFromEditor === 'function') {
                window.gShaderToy.SetShaderFromEditor(b_was_live, true);
            } else {
                var o_compile_btn = document.querySelector('#sCompile, #compileButton');
                if (o_compile_btn) {
                    o_compile_btn.click();
                }
            }
        },

        saveShader: function() {
            if (this.isMonacoSelected()) {
                this.forceSyncMonacoToActiveDoc();
            }
            var o_save_btn = document.querySelector('#saveButton');
            if (o_save_btn) {
                o_save_btn.click();
            }
        },

        switchPassTab: function(direction) {
            if (!window.gShaderToy) {
                return;
            }

            var n_now = Date.now();
            if (n_now - (this.n_last_pass_switch_time || 0) < 100) {
                return;
            }
            this.n_last_pass_switch_time = n_now;

            var currentPassId = typeof window.gShaderToy.mActiveDoc === 'number'
                ? window.gShaderToy.mActiveDoc
                : 0;

            var a_tab_elements = [];
            var o_current_tab = document.getElementById('tab' + currentPassId);
            if (o_current_tab && o_current_tab.parentElement) {
                a_tab_elements = Array.prototype.slice.call(o_current_tab.parentElement.children).filter(function(el) {
                    return /^tab\d+$/.test(el.id);
                });
            }

            if (!a_tab_elements.length) {
                a_tab_elements = Array.prototype.slice.call(document.querySelectorAll('[id^="tab"]')).filter(function(el) {
                    return /^tab\d+$/.test(el.id);
                });
            }

            if (a_tab_elements.length > 1) {
                var currentDomIndex = -1;
                for (var i = 0; i < a_tab_elements.length; i++) {
                    if (a_tab_elements[i].id === 'tab' + currentPassId) {
                        currentDomIndex = i;
                        break;
                    }
                }

                if (currentDomIndex !== -1) {
                    var nextDomIndex = (currentDomIndex + direction + a_tab_elements.length) % a_tab_elements.length;
                    var o_target_tab = a_tab_elements[nextDomIndex];
                    var n_target_id = parseInt(o_target_tab.id.replace('tab', ''), 10);

                    if (typeof o_target_tab.click === 'function') {
                        o_target_tab.click();
                    }
                    if (window.gShaderToy && window.gShaderToy.mActiveDoc !== n_target_id && typeof window.gShaderToy.ChangePass === 'function') {
                        window.gShaderToy.ChangePass(n_target_id);
                    }
                    if (this.o_editor_monaco && typeof this.o_editor_monaco.focus === 'function') {
                        this.o_editor_monaco.focus();
                    }
                    return;
                }
            }

            var a_valid_ids = [];
            if (Array.isArray(window.gShaderToy.mPass)) {
                for (var p = 0; p < window.gShaderToy.mPass.length; p++) {
                    if (window.gShaderToy.mPass[p]) {
                        a_valid_ids.push(p);
                    }
                }
            } else if (window.gShaderToy.mEffect && Array.isArray(window.gShaderToy.mEffect.mPasses)) {
                for (var ep = 0; ep < window.gShaderToy.mEffect.mPasses.length; ep++) {
                    if (window.gShaderToy.mEffect.mPasses[ep]) {
                        a_valid_ids.push(ep);
                    }
                }
            }

            if (a_valid_ids.length > 1) {
                var currentIndex = a_valid_ids.indexOf(currentPassId);
                if (currentIndex === -1) {
                    currentIndex = 0;
                }
                var nextIndex = (currentIndex + direction + a_valid_ids.length) % a_valid_ids.length;
                var n_fallback_target_id = a_valid_ids[nextIndex];

                var o_fallback_tab = document.getElementById('tab' + n_fallback_target_id);
                if (o_fallback_tab && typeof o_fallback_tab.click === 'function') {
                    o_fallback_tab.click();
                }
                if (window.gShaderToy && window.gShaderToy.mActiveDoc !== n_fallback_target_id && typeof window.gShaderToy.ChangePass === 'function') {
                    window.gShaderToy.ChangePass(n_fallback_target_id);
                }
                if (this.o_editor_monaco && typeof this.o_editor_monaco.focus === 'function') {
                    this.o_editor_monaco.focus();
                }
            }
        },

        setupGlslLanguage: function(monaco) {
            if (this.b_glsl_language_registered) {
                return;
            }
            this.b_glsl_language_registered = true;
            var self = this;

            monaco.languages.register({ id: 'glsl' });

            monaco.languages.setLanguageConfiguration('glsl', {
                wordPattern: /(-?\d*\.\d\w*)|([^\`\~\!\$\%\^\&\*\(\)\-\=\+\[\{\]\}\\\|\;\:\'\"\,\.\<\>\/\?\s]+)/g,
                comments: {
                    lineComment: '//',
                    blockComment: ['/*', '*/']
                },
                brackets: [
                    ['{', '}'],
                    ['[', ']'],
                    ['(', ')']
                ],
                autoClosingPairs: [
                    { open: '[', close: ']' },
                    { open: '{', close: '}' },
                    { open: '(', close: ')' },
                    { open: "'", close: "'", notIn: ['string', 'comment'] },
                    { open: '"', close: '"', notIn: ['string'] }
                ]
            });

            monaco.languages.setMonarchTokensProvider('glsl', {
                defaultToken: '',
                tokenPostfix: '.glsl',
                types: ['bool', 'bvec2', 'bvec3', 'bvec4', 'float', 'int', 'ivec2', 'ivec3', 'ivec4', 'mat2', 'mat2x2', 'mat2x3', 'mat2x4', 'mat3', 'mat3x2', 'mat3x3', 'mat3x4', 'mat4', 'mat4x2', 'mat4x3', 'mat4x4', 'uint', 'uvec2', 'uvec3', 'uvec4', 'vec2', 'vec3', 'vec4', 'void'],
                keywords: ['attribute', 'break', 'case', 'centroid', 'const', 'continue', 'default', 'discard', 'do', 'else', 'false', 'flat', 'for', 'highp', 'if', 'in', 'inout', 'invariant', 'isampler2D', 'isampler2DArray', 'isampler3D', 'isamplerCube', 'layout', 'lowp', 'mediump', 'out', 'precision', 'return', 'sampler2D', 'sampler2DArray', 'sampler2DArrayShadow', 'sampler2DShadow', 'sampler3D', 'samplerCube', 'samplerCubeShadow', 'smooth', 'struct', 'switch', 'true', 'uniform', 'usampler2D', 'usampler2DArray', 'usampler3D', 'usamplerCube', 'varying', 'while'],
                functions: ['radians', 'degrees', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh', 'pow', 'exp', 'log', 'exp2', 'log2', 'sqrt', 'inversesqrt', 'abs', 'sign', 'floor', 'trunc', 'round', 'roundEven', 'ceil', 'fract', 'mod', 'modf', 'min', 'max', 'clamp', 'mix', 'step', 'smoothstep', 'isnan', 'isinf', 'floatBitsToInt', 'floatBitsToUint', 'intBitsToFloat', 'uintBitsToFloat', 'packSnorm2x16', 'unpackSnorm2x16', 'packUnorm2x16', 'unpackUnorm2x16', 'packHalf2x16', 'unpackHalf2x16', 'length', 'distance', 'dot', 'cross', 'normalize', 'faceforward', 'reflect', 'refract', 'matrixCompMult', 'outerProduct', 'transpose', 'determinant', 'inverse', 'lessThan', 'lessThanEqual', 'greaterThan', 'greaterThanEqual', 'equal', 'notEqual', 'any', 'all', 'not', 'textureSize', 'texture', 'texture2D', 'textureCube', 'texture2DProj', 'texture2DLodEXT', 'texture2DProjLodEXT', 'textureCubeLodEXT', 'texture2DGradEXT', 'texture2DProjGradEXT', 'textureCubeGradEXT', 'textureProj', 'textureLod', 'textureOffset', 'texelFetch', 'texelFetchOffset', 'textureProjOffset', 'textureLodOffset', 'textureProjLod', 'textureProjLodOffset', 'textureGrad', 'textureGradOffset', 'textureProjGrad', 'textureProjGradOffset', 'dFdx', 'dFdy', 'fwidth'],
                operators: ['++', '--', '+', '-', '~', '!', '*', '/', '%', '<<', '>>', '<', '>', '<=', '>=', '==', '!=', '&', '^', '|', '&&', '^^', '||', '?', ':', '=', '+=', '-=', '*=', '/=', '%=', '<<=', '>>=', '&=', '^=', '|=', ','],
                brackets: [
                    { token: 'delimiter.curly', open: '{', close: '}' },
                    { token: 'delimiter.parenthesis', open: '(', close: ')' },
                    { token: 'delimiter.square', open: '[', close: ']' },
                    { token: 'delimiter.angle', open: '<', close: '>' }
                ],
                symbols: /[=><!~?:&|+\-*\/\^%]+/,
                integersuffix: /[uU]?/,
                floatsuffix: /[fF]?/,
                func: /[a-zA-Z_0-9]+/,
                tokenizer: {
                    root: [
                        [/\d*\d+[eE]([\-+]?\d+)?(@floatsuffix)/, 'number.float'],
                        [/\d*\.\d+([eE][\-+]?\d+)?(@floatsuffix)/, 'number.float'],
                        [/0[xX][0-9a-fA-F']*[0-9a-fA-F](@integersuffix)/, 'number.hex'],
                        [/([+-]?)\d+(@integersuffix)/, 'number.integer'],
                        [/#(version|define|undef|ifdef|ifndef|else|elsif|endif)/, 'keyword.directive'],
                        [/\$[a-zA-Z0-9]*/, 'regexp'],
                        [/\s[A-Z_][A-Z_0-9]*/, 'constant'],
                        [/gl_[a-zA-Z_0-9]+/, 'keyword.gl'],
                        [
                            /([a-zA-Z_][a-zA-Z_0-9]*)/,
                            {
                                cases: {
                                    '@types': { token: 'keyword.$0' },
                                    '@keywords': { token: 'keyword.$0' },
                                    '@functions': { token: 'keyword.builtins.$0' },
                                    '@default': 'identifier'
                                }
                            }
                        ],
                        [/(\d+(\.\d+))/, 'number.float'],
                        [/\d+/, 'keyword'],
                        [/\/\/.+/, 'comment'],
                        [/\/\*.+?(\*\/)/, 'comment'],
                        [/[{}()\[\]]/, '@brackets'],
                        [
                            /@symbols/,
                            {
                                cases: {
                                    '@operators': 'delimiter',
                                    '@default': ''
                                }
                            }
                        ],
                        [/[;,.]/, 'delimiter']
                    ]
                }
            });

            var a_glsl_keywords = [
                'break', 'case', 'centroid', 'const', 'continue', 'default', 'discard',
                'do', 'else', 'false', 'flat', 'for', 'highp', 'if', 'in', 'inout',
                'invariant', 'layout', 'lowp', 'mediump', 'out', 'precision', 'return',
                'smooth', 'struct', 'switch', 'true', 'uniform', 'varying', 'while'
            ];

            var a_glsl_types = [
                { label: 'bool', detail: 'boolean (true or false)' },
                { label: 'bvec2', detail: '2D boolean vector' },
                { label: 'bvec3', detail: '3D boolean vector' },
                { label: 'bvec4', detail: '4D boolean vector' },
                { label: 'float', detail: 'floating-point scalar' },
                { label: 'int', detail: 'signed integer scalar' },
                { label: 'ivec2', detail: '2D signed integer vector' },
                { label: 'ivec3', detail: '3D signed integer vector' },
                { label: 'ivec4', detail: '4D signed integer vector' },
                { label: 'uint', detail: 'unsigned integer scalar' },
                { label: 'uvec2', detail: '2D unsigned integer vector' },
                { label: 'uvec3', detail: '3D unsigned integer vector' },
                { label: 'uvec4', detail: '4D unsigned integer vector' },
                { label: 'vec2', detail: '2D floating-point vector' },
                { label: 'vec3', detail: '3D floating-point vector' },
                { label: 'vec4', detail: '4D floating-point vector' },
                { label: 'mat2', detail: '2x2 floating-point matrix' },
                { label: 'mat3', detail: '3x3 floating-point matrix' },
                { label: 'mat4', detail: '4x4 floating-point matrix' },
                { label: 'mat2x2', detail: '2x2 floating-point matrix' },
                { label: 'mat2x3', detail: '2x3 floating-point matrix' },
                { label: 'mat2x4', detail: '2x4 floating-point matrix' },
                { label: 'mat3x2', detail: '3x2 floating-point matrix' },
                { label: 'mat3x3', detail: '3x3 floating-point matrix' },
                { label: 'mat3x4', detail: '3x4 floating-point matrix' },
                { label: 'mat4x2', detail: '4x2 floating-point matrix' },
                { label: 'mat4x3', detail: '4x3 floating-point matrix' },
                { label: 'mat4x4', detail: '4x4 floating-point matrix' },
                { label: 'sampler2D', detail: '2D texture sampler' },
                { label: 'sampler3D', detail: '3D texture sampler' },
                { label: 'samplerCube', detail: 'Cube map texture sampler' },
                { label: 'isampler2D', detail: '2D integer texture sampler' },
                { label: 'isampler3D', detail: '3D integer texture sampler' },
                { label: 'isamplerCube', detail: 'Cube map integer texture sampler' },
                { label: 'usampler2D', detail: '2D unsigned integer texture sampler' },
                { label: 'usampler3D', detail: '3D unsigned integer texture sampler' },
                { label: 'usamplerCube', detail: 'Cube map unsigned integer texture sampler' },
                { label: 'void', detail: 'indicates that a function returns no value' }
            ];

            var a_shadertoy_builtins = [
                {
                    label: 'iResolution',
                    detail: 'uniform vec3 iResolution',
                    documentation: 'Viewport resolution in pixels: xy = width and height, z = pixel aspect ratio (x/y).'
                },
                {
                    label: 'iTime',
                    detail: 'uniform float iTime',
                    documentation: 'Shader playback time in seconds.'
                },
                {
                    label: 'iTimeDelta',
                    detail: 'uniform float iTimeDelta',
                    documentation: 'Render time for the previous frame in seconds.'
                },
                {
                    label: 'iFrame',
                    detail: 'uniform int iFrame',
                    documentation: 'Shader playback frame counter.'
                },
                {
                    label: 'iFrameRate',
                    detail: 'uniform float iFrameRate',
                    documentation: 'Estimated framerate in frames per second.'
                },
                {
                    label: 'iMouse',
                    detail: 'uniform vec4 iMouse',
                    documentation: 'Mouse pixel coordinates: xy = current dragging position, zw = click position.'
                },
                {
                    label: 'iDate',
                    detail: 'uniform vec4 iDate',
                    documentation: 'Current date and time: vec4(year, month, day, time_in_seconds).'
                },
                {
                    label: 'iSampleRate',
                    detail: 'uniform float iSampleRate',
                    documentation: 'Sound sample rate in Hz (typically 44100.0).'
                },
                {
                    label: 'iChannel0',
                    detail: 'uniform sampler2D iChannel0',
                    documentation: 'Input texture or buffer channel 0.'
                },
                {
                    label: 'iChannel1',
                    detail: 'uniform sampler2D iChannel1',
                    documentation: 'Input texture or buffer channel 1.'
                },
                {
                    label: 'iChannel2',
                    detail: 'uniform sampler2D iChannel2',
                    documentation: 'Input texture or buffer channel 2.'
                },
                {
                    label: 'iChannel3',
                    detail: 'uniform sampler2D iChannel3',
                    documentation: 'Input texture or buffer channel 3.'
                },
                {
                    label: 'iChannelResolution',
                    detail: 'uniform vec3 iChannelResolution[4]',
                    documentation: 'Input channel resolution array in pixels.'
                },
                {
                    label: 'fragCoord',
                    detail: 'in vec2 fragCoord',
                    documentation: 'Input fragment pixel coordinate within the viewport (origin at bottom-left).'
                },
                {
                    label: 'fragColor',
                    detail: 'out vec4 fragColor',
                    documentation: 'Output fragment color (RGBA in 0.0 to 1.0 range).'
                }
            ];

            var a_glsl_functions = [
                { label: 'radians', insertText: 'radians(${1:degrees})', detail: 'genType radians(genType degrees)', documentation: 'Converts degrees to radians.' },
                { label: 'degrees', insertText: 'degrees(${1:radians})', detail: 'genType degrees(genType radians)', documentation: 'Converts radians to degrees.' },
                { label: 'sin', insertText: 'sin(${1:angle})', detail: 'genType sin(genType angle)', documentation: 'Returns the sine of angle in radians.' },
                { label: 'cos', insertText: 'cos(${1:angle})', detail: 'genType cos(genType angle)', documentation: 'Returns the cosine of angle in radians.' },
                { label: 'tan', insertText: 'tan(${1:angle})', detail: 'genType tan(genType angle)', documentation: 'Returns the tangent of angle in radians.' },
                { label: 'asin', insertText: 'asin(${1:x})', detail: 'genType asin(genType x)', documentation: 'Returns the arcsine of x.' },
                { label: 'acos', insertText: 'acos(${1:x})', detail: 'genType acos(genType x)', documentation: 'Returns the arccosine of x.' },
                { label: 'atan', insertText: 'atan(${1:y}, ${2:x})', detail: 'genType atan(genType y, genType x)', documentation: 'Returns the arc-tangent of y, x or y_over_x.' },
                { label: 'sinh', insertText: 'sinh(${1:x})', detail: 'genType sinh(genType x)', documentation: 'Returns the hyperbolic sine of x.' },
                { label: 'cosh', insertText: 'cosh(${1:x})', detail: 'genType cosh(genType x)', documentation: 'Returns the hyperbolic cosine of x.' },
                { label: 'tanh', insertText: 'tanh(${1:x})', detail: 'genType tanh(genType x)', documentation: 'Returns the hyperbolic tangent of x.' },
                { label: 'asinh', insertText: 'asinh(${1:x})', detail: 'genType asinh(genType x)', documentation: 'Returns the inverse hyperbolic sine of x.' },
                { label: 'acosh', insertText: 'acosh(${1:x})', detail: 'genType acosh(genType x)', documentation: 'Returns the inverse hyperbolic cosine of x.' },
                { label: 'atanh', insertText: 'atanh(${1:x})', detail: 'genType atanh(genType x)', documentation: 'Returns the inverse hyperbolic tangent of x.' },
                { label: 'pow', insertText: 'pow(${1:x}, ${2:y})', detail: 'genType pow(genType x, genType y)', documentation: 'Returns x raised to the power of y (x^y).' },
                { label: 'exp', insertText: 'exp(${1:x})', detail: 'genType exp(genType x)', documentation: 'Returns natural exponentiation of x (e^x).' },
                { label: 'log', insertText: 'log(${1:x})', detail: 'genType log(genType x)', documentation: 'Returns natural logarithm of x (ln(x)).' },
                { label: 'exp2', insertText: 'exp2(${1:x})', detail: 'genType exp2(genType x)', documentation: 'Returns 2 raised to the power of x (2^x).' },
                { label: 'log2', insertText: 'log2(${1:x})', detail: 'genType log2(genType x)', documentation: 'Returns base 2 logarithm of x.' },
                { label: 'sqrt', insertText: 'sqrt(${1:x})', detail: 'genType sqrt(genType x)', documentation: 'Returns square root of x.' },
                { label: 'inversesqrt', insertText: 'inversesqrt(${1:x})', detail: 'genType inversesqrt(genType x)', documentation: 'Returns 1 / sqrt(x).' },
                { label: 'abs', insertText: 'abs(${1:x})', detail: 'genType abs(genType x)', documentation: 'Returns the absolute value of x.' },
                { label: 'sign', insertText: 'sign(${1:x})', detail: 'genType sign(genType x)', documentation: 'Returns 1.0 if x > 0, 0.0 if x == 0, and -1.0 if x < 0.' },
                { label: 'floor', insertText: 'floor(${1:x})', detail: 'genType floor(genType x)', documentation: 'Returns the largest integer less than or equal to x.' },
                { label: 'trunc', insertText: 'trunc(${1:x})', detail: 'genType trunc(genType x)', documentation: 'Returns the integer value obtained by truncating the fraction part.' },
                { label: 'round', insertText: 'round(${1:x})', detail: 'genType round(genType x)', documentation: 'Returns the nearest integer to x.' },
                { label: 'roundEven', insertText: 'roundEven(${1:x})', detail: 'genType roundEven(genType x)', documentation: 'Returns the nearest even integer to x.' },
                { label: 'ceil', insertText: 'ceil(${1:x})', detail: 'genType ceil(genType x)', documentation: 'Returns the smallest integer greater than or equal to x.' },
                { label: 'fract', insertText: 'fract(${1:x})', detail: 'genType fract(genType x)', documentation: 'Returns fraction part: x - floor(x).' },
                { label: 'mod', insertText: 'mod(${1:x}, ${2:y})', detail: 'genType mod(genType x, genType y)', documentation: 'Modulo operation: x - y * floor(x/y).' },
                { label: 'min', insertText: 'min(${1:x}, ${2:y})', detail: 'genType min(genType x, genType y)', documentation: 'Returns the smaller of x and y.' },
                { label: 'max', insertText: 'max(${1:x}, ${2:y})', detail: 'genType max(genType x, genType y)', documentation: 'Returns the larger of x and y.' },
                { label: 'clamp', insertText: 'clamp(${1:x}, ${2:minVal}, ${3:maxVal})', detail: 'genType clamp(genType x, minVal, maxVal)', documentation: 'Constrains x to lie between minVal and maxVal.' },
                { label: 'mix', insertText: 'mix(${1:x}, ${2:y}, ${3:a})', detail: 'genType mix(genType x, genType y, genType a)', documentation: 'Linear interpolation between x and y: x*(1-a) + y*a.' },
                { label: 'step', insertText: 'step(${1:edge}, ${2:x})', detail: 'genType step(genType edge, genType x)', documentation: 'Returns 0.0 if x < edge, otherwise 1.0.' },
                { label: 'smoothstep', insertText: 'smoothstep(${1:edge0}, ${2:edge1}, ${3:x})', detail: 'genType smoothstep(genType edge0, genType edge1, genType x)', documentation: 'Hermite interpolation between 0.0 and 1.0 when edge0 < x < edge1.' },
                { label: 'isnan', insertText: 'isnan(${1:x})', detail: 'genBType isnan(genType x)', documentation: 'Returns true if x is NaN.' },
                { label: 'isinf', insertText: 'isinf(${1:x})', detail: 'genBType isinf(genType x)', documentation: 'Returns true if x is positive or negative infinity.' },
                { label: 'length', insertText: 'length(${1:x})', detail: 'float length(genType x)', documentation: 'Returns the length (magnitude) of vector x.' },
                { label: 'distance', insertText: 'distance(${1:p0}, ${2:p1})', detail: 'float distance(genType p0, genType p1)', documentation: 'Returns the Euclidean distance between p0 and p1.' },
                { label: 'dot', insertText: 'dot(${1:x}, ${2:y})', detail: 'float dot(genType x, genType y)', documentation: 'Returns the scalar dot product of x and y.' },
                { label: 'cross', insertText: 'cross(${1:x}, ${2:y})', detail: 'vec3 cross(vec3 x, vec3 y)', documentation: 'Returns the cross product of two 3D vectors.' },
                { label: 'normalize', insertText: 'normalize(${1:x})', detail: 'genType normalize(genType x)', documentation: 'Returns a vector in the same direction but with unit length.' },
                { label: 'faceforward', insertText: 'faceforward(${1:N}, ${2:I}, ${3:Nref})', detail: 'genType faceforward(genType N, genType I, genType Nref)', documentation: 'Returns N if dot(Nref, I) < 0, else -N.' },
                { label: 'reflect', insertText: 'reflect(${1:I}, ${2:N})', detail: 'genType reflect(genType I, genType N)', documentation: 'Calculates reflection direction: I - 2 * dot(N, I) * N.' },
                { label: 'refract', insertText: 'refract(${1:I}, ${2:N}, ${3:eta})', detail: 'genType refract(genType I, genType N, float eta)', documentation: 'Calculates refraction vector using Snell law.' },
                { label: 'matrixCompMult', insertText: 'matrixCompMult(${1:x}, ${2:y})', detail: 'mat matrixCompMult(mat x, mat y)', documentation: 'Performs component-wise matrix multiplication.' },
                { label: 'outerProduct', insertText: 'outerProduct(${1:c}, ${2:r})', detail: 'mat outerProduct(vec c, vec r)', documentation: 'Calculates outer product of a column vector and a row vector.' },
                { label: 'transpose', insertText: 'transpose(${1:m})', detail: 'mat transpose(mat m)', documentation: 'Transposes matrix m.' },
                { label: 'determinant', insertText: 'determinant(${1:m})', detail: 'float determinant(mat m)', documentation: 'Returns the determinant of square matrix m.' },
                { label: 'inverse', insertText: 'inverse(${1:m})', detail: 'mat inverse(mat m)', documentation: 'Returns the inverse of matrix m.' },
                { label: 'lessThan', insertText: 'lessThan(${1:x}, ${2:y})', detail: 'bvec lessThan(vec x, vec y)', documentation: 'Component-wise x < y.' },
                { label: 'lessThanEqual', insertText: 'lessThanEqual(${1:x}, ${2:y})', detail: 'bvec lessThanEqual(vec x, vec y)', documentation: 'Component-wise x <= y.' },
                { label: 'greaterThan', insertText: 'greaterThan(${1:x}, ${2:y})', detail: 'bvec greaterThan(vec x, vec y)', documentation: 'Component-wise x > y.' },
                { label: 'greaterThanEqual', insertText: 'greaterThanEqual(${1:x}, ${2:y})', detail: 'bvec greaterThanEqual(vec x, vec y)', documentation: 'Component-wise x >= y.' },
                { label: 'equal', insertText: 'equal(${1:x}, ${2:y})', detail: 'bvec equal(vec x, vec y)', documentation: 'Component-wise x == y.' },
                { label: 'notEqual', insertText: 'notEqual(${1:x}, ${2:y})', detail: 'bvec notEqual(vec x, vec y)', documentation: 'Component-wise x != y.' },
                { label: 'any', insertText: 'any(${1:x})', detail: 'bool any(bvec x)', documentation: 'Returns true if any component of boolean vector x is true.' },
                { label: 'all', insertText: 'all(${1:x})', detail: 'bool all(bvec x)', documentation: 'Returns true if all components of boolean vector x are true.' },
                { label: 'not', insertText: 'not(${1:x})', detail: 'bvec not(bvec x)', documentation: 'Component-wise logical complement.' },
                { label: 'texture', insertText: 'texture(${1:iChannel0}, ${2:uv})', detail: 'vec4 texture(sampler2D sampler, vec2 uv)', documentation: 'Samples texture at coordinate uv.' },
                { label: 'textureLod', insertText: 'textureLod(${1:iChannel0}, ${2:uv}, ${3:lod})', detail: 'vec4 textureLod(sampler2D sampler, vec2 uv, float lod)', documentation: 'Samples texture at coordinate uv with explicit LOD level.' },
                { label: 'textureSize', insertText: 'textureSize(${1:iChannel0}, ${2:lod})', detail: 'ivec2 textureSize(sampler2D sampler, int lod)', documentation: 'Retrieves dimensions of texture image at specified level of detail.' },
                { label: 'texelFetch', insertText: 'texelFetch(${1:iChannel0}, ${2:ivec2(fragCoord)}, ${3:0})', detail: 'vec4 texelFetch(sampler2D sampler, ivec2 P, int lod)', documentation: 'Fetches single texel from texture without filtering.' },
                { label: 'dFdx', insertText: 'dFdx(${1:p})', detail: 'genType dFdx(genType p)', documentation: 'Returns partial derivative with respect to window x coordinate.' },
                { label: 'dFdy', insertText: 'dFdy(${1:p})', detail: 'genType dFdy(genType p)', documentation: 'Returns partial derivative with respect to window y coordinate.' },
                { label: 'fwidth', insertText: 'fwidth(${1:p})', detail: 'genType fwidth(genType p)', documentation: 'Returns sum of absolute derivatives: abs(dFdx(p)) + abs(dFdy(p)).' }
            ];

            var a_glsl_snippets = [
                {
                    label: 'mainImage',
                    detail: 'ShaderToy mainImage template',
                    documentation: 'Standard ShaderToy mainImage entrypoint with aspect-corrected normalized UV coordinates.',
                    insertText: [
                        'void mainImage(out vec4 fragColor, in vec2 fragCoord) {',
                        '    vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;',
                        '',
                        '    vec3 col = vec3(0.0);',
                        '    ${0}',
                        '    fragColor = vec4(col, 1.0);',
                        '}'
                    ].join('\n')
                },
                {
                    label: 'uv',
                    detail: 'Normalized coordinates snippet',
                    documentation: 'Calculates aspect-corrected screen UV with center at (0, 0).',
                    insertText: 'vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;'
                },
                {
                    label: 'rot',
                    detail: '2D rotation matrix',
                    documentation: 'Returns a 2x2 rotation matrix for angle a.',
                    insertText: [
                        'mat2 rot(float a) {',
                        '    float s = sin(a), c = cos(a);',
                        '    return mat2(c, -s, s, c);',
                        '}'
                    ].join('\n')
                },
                {
                    label: 'palette',
                    detail: 'Cosine color palette (Inigo Quilez)',
                    documentation: 'Generates color palette from cosine formula: a + b * cos(2*PI*(c*t + d)).',
                    insertText: [
                        'vec3 palette(float t, vec3 a, vec3 b, vec3 c, vec3 d) {',
                        '    return a + b * cos(6.28318530718 * (c * t + d));',
                        '}'
                    ].join('\n')
                },
                {
                    label: 'sdSphere',
                    detail: 'Sphere SDF primitive',
                    documentation: 'Signed distance field function for a sphere of radius r.',
                    insertText: [
                        'float sdSphere(vec3 p, float r) {',
                        '    return length(p) - r;',
                        '}'
                    ].join('\n')
                },
                {
                    label: 'sdBox',
                    detail: 'Box SDF primitive',
                    documentation: 'Signed distance field function for an axis-aligned box with half-dimensions b.',
                    insertText: [
                        'float sdBox(vec3 p, vec3 b) {',
                        '    vec3 q = abs(p) - b;',
                        '    return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);',
                        '}'
                    ].join('\n')
                },
                {
                    label: 'raymarch',
                    detail: 'Basic raymarching loop',
                    documentation: 'Standard raymarching loop stepping along ray rd from origin ro.',
                    insertText: [
                        'float rayMarch(vec3 ro, vec3 rd) {',
                        '    float dO = 0.0;',
                        '    for (int i = 0; i < ${1:100}; i++) {',
                        '        vec3 p = ro + rd * dO;',
                        '        float dS = ${2:map}(p);',
                        '        dO += dS;',
                        '        if (dO > ${3:100.0} || abs(dS) < ${4:0.001}) break;',
                        '    }',
                        '    return dO;',
                        '}'
                    ].join('\n')
                },
                {
                    label: 'hash21',
                    detail: '2D to 1D pseudo-random hash',
                    documentation: 'Generates deterministic pseudo-random float in [0.0, 1.0) from vec2 coordinate.',
                    insertText: [
                        'float hash21(vec2 p) {',
                        '    p = fract(p * vec2(123.34, 456.21));',
                        '    p += dot(p, p + 45.32);',
                        '    return fract(p.x * p.y);',
                        '}'
                    ].join('\n')
                },
                {
                    label: 'PI',
                    detail: '#define PI 3.14159265359',
                    documentation: 'Standard PI constant macro definition.',
                    insertText: '#define PI 3.14159265359'
                },
                {
                    label: 'TAU',
                    detail: '#define TAU 6.28318530718',
                    documentation: 'Standard TAU (2*PI) constant macro definition.',
                    insertText: '#define TAU 6.28318530718'
                }
            ];

            var a_swizzles = [
                'x', 'y', 'z', 'w',
                'r', 'g', 'b', 'a',
                'xy', 'xz', 'yz', 'zw',
                'rg', 'rb', 'gb', 'ba',
                'xyz', 'rgb', 'xyw', 'yzw',
                'xyzw', 'rgba', 'st', 'stp', 'stpq'
            ];

            var a_glsl_directives = [
                {
                    label: '#define',
                    kind: monaco.languages.CompletionItemKind.Snippet,
                    detail: 'preprocessor macro definition',
                    documentation: 'Defines a preprocessor macro or constant.',
                    insertText: '#define ${1:NAME} ${2:VALUE}'
                },
                {
                    label: '#define PI',
                    kind: monaco.languages.CompletionItemKind.Snippet,
                    detail: '#define PI 3.14159265359',
                    documentation: 'Standard PI constant macro definition.',
                    insertText: '#define PI 3.14159265359'
                },
                {
                    label: '#define TAU',
                    kind: monaco.languages.CompletionItemKind.Snippet,
                    detail: '#define TAU 6.28318530718',
                    documentation: 'Standard TAU (2*PI) constant macro definition.',
                    insertText: '#define TAU 6.28318530718'
                },
                {
                    label: '#undef',
                    kind: monaco.languages.CompletionItemKind.Snippet,
                    detail: 'undefine preprocessor macro',
                    documentation: 'Undefines a previously defined macro.',
                    insertText: '#undef ${1:NAME}'
                },
                {
                    label: '#ifdef',
                    kind: monaco.languages.CompletionItemKind.Snippet,
                    detail: 'conditional compilation (if defined)',
                    documentation: 'Compiles enclosed code only if macro is defined.',
                    insertText: [
                        '#ifdef ${1:MACRO}',
                        '${0}',
                        '#endif'
                    ].join('\n')
                },
                {
                    label: '#ifndef',
                    kind: monaco.languages.CompletionItemKind.Snippet,
                    detail: 'conditional compilation (if not defined)',
                    documentation: 'Compiles enclosed code only if macro is not defined.',
                    insertText: [
                        '#ifndef ${1:MACRO}',
                        '${0}',
                        '#endif'
                    ].join('\n')
                },
                {
                    label: '#if',
                    kind: monaco.languages.CompletionItemKind.Snippet,
                    detail: 'conditional compilation',
                    documentation: 'Compiles enclosed code if constant expression is non-zero.',
                    insertText: [
                        '#if ${1:CONDITION}',
                        '${0}',
                        '#endif'
                    ].join('\n')
                },
                {
                    label: '#elif',
                    kind: monaco.languages.CompletionItemKind.Snippet,
                    detail: 'alternative conditional branch',
                    documentation: 'Alternative branch for #if directive.',
                    insertText: '#elif ${1:CONDITION}'
                },
                {
                    label: '#else',
                    kind: monaco.languages.CompletionItemKind.Snippet,
                    detail: 'default conditional branch',
                    documentation: 'Default branch for #if or #ifdef directive.',
                    insertText: '#else'
                },
                {
                    label: '#endif',
                    kind: monaco.languages.CompletionItemKind.Snippet,
                    detail: 'end conditional block',
                    documentation: 'Closes a conditional compilation block.',
                    insertText: '#endif'
                },
                {
                    label: '#version',
                    kind: monaco.languages.CompletionItemKind.Snippet,
                    detail: 'GLSL version specification',
                    documentation: 'Specifies the GLSL language version.',
                    insertText: '#version ${1:300 es}'
                },
                {
                    label: '#extension',
                    kind: monaco.languages.CompletionItemKind.Snippet,
                    detail: 'compiler extension behavior',
                    documentation: 'Controls compiler behavior for specific GLSL extensions.',
                    insertText: '#extension ${1:extension_name} : ${2:enable}'
                },
                {
                    label: '#pragma',
                    kind: monaco.languages.CompletionItemKind.Snippet,
                    detail: 'compiler pragma directive',
                    documentation: 'Passes implementation-dependent instructions to compiler.',
                    insertText: '#pragma ${1:instruction}'
                }
            ];

            monaco.languages.registerCompletionItemProvider('glsl', {
                triggerCharacters: ['.', '#'],
                provideCompletionItems: function(model, position) {
                    var o_word = model.getWordUntilPosition(position);
                    var o_range = {
                        startLineNumber: position.lineNumber,
                        endLineNumber: position.lineNumber,
                        startColumn: o_word.startColumn,
                        endColumn: o_word.endColumn
                    };
                    var s_line_content = model.getLineContent(position.lineNumber);
                    var b_is_dot_access = o_word.startColumn > 1 && s_line_content.charAt(o_word.startColumn - 2) === '.';

                    var b_has_hash_prefix = o_word.word && o_word.word.charAt(0) === '#';
                    var b_has_preceding_hash = !b_has_hash_prefix && o_word.startColumn > 1 && s_line_content.charAt(o_word.startColumn - 2) === '#';
                    var b_is_hash_access = b_has_hash_prefix || b_has_preceding_hash;

                    var a_suggestions = [];

                    if (b_is_dot_access) {
                        a_swizzles.forEach(function(s_swizzle) {
                            a_suggestions.push({
                                label: s_swizzle,
                                kind: monaco.languages.CompletionItemKind.Field,
                                detail: 'swizzle: .' + s_swizzle,
                                insertText: s_swizzle,
                                range: o_range
                            });
                        });
                        return { suggestions: a_suggestions };
                    }

                    if (b_is_hash_access) {
                        var n_hash_start_col = b_has_preceding_hash ? (o_word.startColumn - 1) : o_word.startColumn;
                        var o_hash_range = {
                            startLineNumber: position.lineNumber,
                            endLineNumber: position.lineNumber,
                            startColumn: n_hash_start_col,
                            endColumn: o_word.endColumn
                        };

                        a_glsl_directives.forEach(function(o_dir) {
                            a_suggestions.push({
                                label: o_dir.label,
                                kind: o_dir.kind,
                                detail: o_dir.detail,
                                documentation: o_dir.documentation,
                                insertText: o_dir.insertText,
                                insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
                                range: o_hash_range
                            });
                        });
                        return { suggestions: a_suggestions };
                    }

                    a_glsl_keywords.forEach(function(s_kw) {
                        a_suggestions.push({
                            label: s_kw,
                            kind: monaco.languages.CompletionItemKind.Keyword,
                            insertText: s_kw,
                            range: o_range
                        });
                    });

                    a_glsl_types.forEach(function(o_t) {
                        a_suggestions.push({
                            label: o_t.label,
                            kind: monaco.languages.CompletionItemKind.TypeParameter,
                            detail: o_t.detail,
                            insertText: o_t.label,
                            range: o_range
                        });
                    });

                    a_shadertoy_builtins.forEach(function(o_b) {
                        a_suggestions.push({
                            label: o_b.label,
                            kind: monaco.languages.CompletionItemKind.Variable,
                            detail: o_b.detail,
                            documentation: o_b.documentation,
                            insertText: o_b.label,
                            range: o_range
                        });
                    });

                    a_glsl_functions.forEach(function(o_fn) {
                        a_suggestions.push({
                            label: o_fn.label,
                            kind: monaco.languages.CompletionItemKind.Function,
                            detail: o_fn.detail,
                            documentation: o_fn.documentation,
                            insertText: o_fn.insertText,
                            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
                            range: o_range
                        });
                    });

                    a_glsl_snippets.forEach(function(o_sn) {
                        a_suggestions.push({
                            label: o_sn.label,
                            kind: monaco.languages.CompletionItemKind.Snippet,
                            detail: o_sn.detail,
                            documentation: o_sn.documentation,
                            insertText: o_sn.insertText,
                            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
                            range: o_range
                        });
                    });

                    a_glsl_directives.forEach(function(o_dir) {
                        a_suggestions.push({
                            label: o_dir.label,
                            kind: o_dir.kind,
                            detail: o_dir.detail,
                            documentation: o_dir.documentation,
                            insertText: o_dir.insertText,
                            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
                            range: o_range
                        });
                    });

                    return { suggestions: a_suggestions };
                }
            });

            var o_glsl_docs = {
                iResolution: {
                    signature: 'uniform vec3 iResolution;',
                    description: '**Viewport resolution** (in pixels):\n- `iResolution.x` — viewport width in pixels\n- `iResolution.y` — viewport height in pixels\n- `iResolution.z` — pixel aspect ratio (`x / y`)'
                },
                iTime: {
                    signature: 'uniform float iTime;',
                    description: '**Playback time**: elapsed shader playback time in seconds.'
                },
                iTimeDelta: {
                    signature: 'uniform float iTimeDelta;',
                    description: '**Delta time**: render duration of the previous frame in seconds (dt).'
                },
                iFrame: {
                    signature: 'uniform int iFrame;',
                    description: '**Frame counter**: sequential frame index since playback started or reset (0, 1, 2, ...).'
                },
                iFrameRate: {
                    signature: 'uniform float iFrameRate;',
                    description: '**Frame rate**: estimated playback frame rate in frames per second (FPS).'
                },
                iMouse: {
                    signature: 'uniform vec4 iMouse;',
                    description: '**Mouse coordinates** (in pixels):\n- `iMouse.xy` — current mouse position (while button is held, or last position when released)\n- `iMouse.zw` — mouse click down coordinates\n- `iMouse.z > 0.0` — left mouse button is currently pressed\n- `iMouse.w > 0.0` — mouse button was clicked in this frame'
                },
                iDate: {
                    signature: 'uniform vec4 iDate;',
                    description: '**Current date & time**:\n- `iDate.x` — Year (e.g. 2026)\n- `iDate.y` — Month (1 - 12)\n- `iDate.z` — Day (1 - 31)\n- `iDate.w` — Time in seconds since midnight (`hours * 3600 + minutes * 60 + seconds`)'
                },
                iSampleRate: {
                    signature: 'uniform float iSampleRate;',
                    description: '**Sound sample rate**: output audio sample frequency in Hz (typically 44100.0).'
                },
                iChannel0: {
                    signature: 'uniform sampler2D iChannel0;',
                    description: '**Input channel 0**: texture, buffer, audio, keyboard, or video bound to slot 0.'
                },
                iChannel1: {
                    signature: 'uniform sampler2D iChannel1;',
                    description: '**Input channel 1**: texture, buffer, audio, keyboard, or video bound to slot 1.'
                },
                iChannel2: {
                    signature: 'uniform sampler2D iChannel2;',
                    description: '**Input channel 2**: texture, buffer, audio, keyboard, or video bound to slot 2.'
                },
                iChannel3: {
                    signature: 'uniform sampler2D iChannel3;',
                    description: '**Input channel 3**: texture, buffer, audio, keyboard, or video bound to slot 3.'
                },
                iChannelResolution: {
                    signature: 'uniform vec3 iChannelResolution[4];',
                    description: '**Channel resolutions**: array of vec3 containing width, height, and depth/aspect of each input channel.'
                },
                fragCoord: {
                    signature: 'in vec2 fragCoord;',
                    description: '**Fragment coordinates**: pixel position ranging from (0.5, 0.5) to (iResolution.x - 0.5, iResolution.y - 0.5). Origin (0, 0) is at bottom-left.'
                },
                fragColor: {
                    signature: 'out vec4 fragColor;',
                    description: '**Fragment color output**: output RGBA color of the pixel, each component typically in [0.0, 1.0].'
                },
                radians: {
                    signature: 'genType radians(genType degrees)',
                    description: 'Converts degrees to radians: `degrees * (PI / 180.0)`.'
                },
                degrees: {
                    signature: 'genType degrees(genType radians)',
                    description: 'Converts radians to degrees: `radians * (180.0 / PI)`.'
                },
                sin: {
                    signature: 'genType sin(genType angle)',
                    description: 'Computes the trigonometric sine of the angle in radians.'
                },
                cos: {
                    signature: 'genType cos(genType angle)',
                    description: 'Computes the trigonometric cosine of the angle in radians.'
                },
                tan: {
                    signature: 'genType tan(genType angle)',
                    description: 'Computes the trigonometric tangent: `sin(angle) / cos(angle)`.'
                },
                asin: {
                    signature: 'genType asin(genType x)',
                    description: 'Computes arcsine in [-PI/2, PI/2]. Undefined if `abs(x) > 1.0`.'
                },
                acos: {
                    signature: 'genType acos(genType x)',
                    description: 'Computes arccosine in [0, PI]. Undefined if `abs(x) > 1.0`.'
                },
                atan: {
                    signature: 'genType atan(genType y, genType x)\ngenType atan(genType y_over_x)',
                    description: 'Computes arc-tangent. Two-argument form returns angle in [-PI, PI] evaluating signs of both arguments (atan2).'
                },
                sinh: { signature: 'genType sinh(genType x)', description: 'Computes hyperbolic sine: `(e^x - e^(-x)) / 2.0`.' },
                cosh: { signature: 'genType cosh(genType x)', description: 'Computes hyperbolic cosine: `(e^x + e^(-x)) / 2.0`.' },
                tanh: { signature: 'genType tanh(genType x)', description: 'Computes hyperbolic tangent: `sinh(x) / cosh(x)`.' },
                asinh: { signature: 'genType asinh(genType x)', description: 'Computes inverse hyperbolic sine.' },
                acosh: { signature: 'genType acosh(genType x)', description: 'Computes inverse hyperbolic cosine. Undefined if `x < 1.0`.' },
                atanh: { signature: 'genType atanh(genType x)', description: 'Computes inverse hyperbolic tangent. Undefined if `abs(x) >= 1.0`.' },
                pow: {
                    signature: 'genType pow(genType x, genType y)',
                    description: 'Calculates x raised to power y (`x^y`). Undefined if `x < 0.0`, or if `x == 0.0` and `y <= 0.0`.'
                },
                exp: {
                    signature: 'genType exp(genType x)',
                    description: 'Computes natural exponential `e^x`.'
                },
                log: {
                    signature: 'genType log(genType x)',
                    description: 'Computes natural logarithm `ln(x)`. Undefined if `x <= 0.0`.'
                },
                exp2: {
                    signature: 'genType exp2(genType x)',
                    description: 'Computes base-2 exponential `2^x`.'
                },
                log2: {
                    signature: 'genType log2(genType x)',
                    description: 'Computes base-2 logarithm `log2(x)`. Undefined if `x <= 0.0`.'
                },
                sqrt: {
                    signature: 'genType sqrt(genType x)',
                    description: 'Computes square root `sqrt(x)`. Undefined if `x < 0.0`.'
                },
                inversesqrt: {
                    signature: 'genType inversesqrt(genType x)',
                    description: 'Computes reciprocal square root `1.0 / sqrt(x)`. Highly optimized on GPU hardware.'
                },
                abs: {
                    signature: 'genType abs(genType x)',
                    description: 'Returns the absolute value `abs(x)`.'
                },
                sign: {
                    signature: 'genType sign(genType x)',
                    description: 'Returns `1.0` if `x > 0.0`, `0.0` if `x == 0.0`, and `-1.0` if `x < 0.0`.'
                },
                floor: {
                    signature: 'genType floor(genType x)',
                    description: 'Returns the largest integer less than or equal to x (floor).'
                },
                trunc: {
                    signature: 'genType trunc(genType x)',
                    description: 'Truncates fractional part towards zero.'
                },
                round: {
                    signature: 'genType round(genType x)',
                    description: 'Rounds x to the nearest integer.'
                },
                roundEven: {
                    signature: 'genType roundEven(genType x)',
                    description: 'Rounds x to nearest even integer (banker\'s rounding).'
                },
                ceil: {
                    signature: 'genType ceil(genType x)',
                    description: 'Returns the smallest integer greater than or equal to x (ceil).'
                },
                fract: {
                    signature: 'genType fract(genType x)',
                    description: 'Returns fractional part: `x - floor(x)`. Always in [0.0, 1.0).'
                },
                mod: {
                    signature: 'genType mod(genType x, genType y)\ngenType mod(genType x, float y)',
                    description: 'Modulo operation: `x - y * floor(x / y)`.'
                },
                min: {
                    signature: 'genType min(genType x, genType y)\ngenType min(genType x, float y)',
                    description: 'Returns the minimum of two values.'
                },
                max: {
                    signature: 'genType max(genType x, genType y)\ngenType max(genType x, float y)',
                    description: 'Returns the maximum of two values.'
                },
                clamp: {
                    signature: 'genType clamp(genType x, genType minVal, genType maxVal)\ngenType clamp(genType x, float minVal, float maxVal)',
                    description: 'Constrains x to lie between minVal and maxVal:\n`min(max(x, minVal), maxVal)`'
                },
                mix: {
                    signature: 'genType mix(genType x, genType y, genType a)\ngenType mix(genType x, genType y, float a)',
                    description: '**Linear interpolation (lerp)** between x and y:\n`x * (1.0 - a) + y * a`\nReturns `x` when `a == 0.0`, and `y` when `a == 1.0`.'
                },
                step: {
                    signature: 'genType step(genType edge, genType x)\ngenType step(float edge, genType x)',
                    description: 'Step function: returns `0.0` if `x < edge`, otherwise `1.0`.'
                },
                smoothstep: {
                    signature: 'genType smoothstep(genType edge0, genType edge1, genType x)\ngenType smoothstep(float edge0, float edge1, genType x)',
                    description: '**Smooth Hermite interpolation** between 0.0 and 1.0:\n```glsl\nt = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);\nreturn t * t * (3.0 - 2.0 * t);\n```\nProvides smooth C1 transition with zero 1st derivatives at boundaries.'
                },
                isnan: { signature: 'genBType isnan(genType x)', description: 'Returns true if x is NaN (Not a Number).' },
                isinf: { signature: 'genBType isinf(genType x)', description: 'Returns true if x is positive or negative infinity.' },
                length: {
                    signature: 'float length(genType x)',
                    description: 'Calculates the Euclidean vector length (magnitude):\n`sqrt(x[0]*x[0] + x[1]*x[1] + ...)`'
                },
                distance: {
                    signature: 'float distance(genType p0, genType p1)',
                    description: 'Returns the Euclidean distance between points p0 and p1: `length(p0 - p1)`.'
                },
                dot: {
                    signature: 'float dot(genType x, genType y)',
                    description: 'Calculates scalar dot product: `x[0]*y[0] + x[1]*y[1] + ...`\nEquivalent to `length(x) * length(y) * cos(angle)`.'
                },
                cross: {
                    signature: 'vec3 cross(vec3 x, vec3 y)',
                    description: 'Calculates vector cross product. The result is perpendicular to both x and y.'
                },
                normalize: {
                    signature: 'genType normalize(genType x)',
                    description: 'Returns unit vector pointing in the same direction: `x / length(x)`.'
                },
                faceforward: {
                    signature: 'genType faceforward(genType N, genType I, genType Nref)',
                    description: 'Returns N oriented towards the viewer: returns N if `dot(Nref, I) < 0.0`, else `-N`.'
                },
                reflect: {
                    signature: 'genType reflect(genType I, genType N)',
                    description: 'Calculates reflection direction for incident vector I and surface normal N:\n`I - 2.0 * dot(N, I) * N`'
                },
                refract: {
                    signature: 'genType refract(genType I, genType N, float eta)',
                    description: 'Calculates refraction vector using Snell\'s law with index of refraction ratio eta. Returns 0.0 vector on total internal reflection.'
                },
                matrixCompMult: { signature: 'mat matrixCompMult(mat x, mat y)', description: 'Performs component-wise matrix multiplication.' },
                outerProduct: { signature: 'mat outerProduct(vec c, vec r)', description: 'Calculates outer product of column vector c and row vector r.' },
                transpose: { signature: 'mat transpose(mat m)', description: 'Transposes matrix m (flips rows and columns).' },
                determinant: { signature: 'float determinant(mat m)', description: 'Calculates determinant of square matrix m.' },
                inverse: { signature: 'mat inverse(mat m)', description: 'Computes inverse of matrix m such that `m * inverse(m) == identity`.' },
                lessThan: { signature: 'bvec lessThan(vec x, vec y)', description: 'Component-wise `x < y`.' },
                lessThanEqual: { signature: 'bvec lessThanEqual(vec x, vec y)', description: 'Component-wise `x <= y`.' },
                greaterThan: { signature: 'bvec greaterThan(vec x, vec y)', description: 'Component-wise `x > y`.' },
                greaterThanEqual: { signature: 'bvec greaterThanEqual(vec x, vec y)', description: 'Component-wise `x >= y`.' },
                equal: { signature: 'bvec equal(vec x, vec y)', description: 'Component-wise `x == y`.' },
                notEqual: { signature: 'bvec notEqual(vec x, vec y)', description: 'Component-wise `x != y`.' },
                any: { signature: 'bool any(bvec x)', description: 'Returns true if any component of boolean vector is true.' },
                all: { signature: 'bool all(bvec x)', description: 'Returns true if all components of boolean vector are true.' },
                not: { signature: 'bvec not(bvec x)', description: 'Logical NOT of boolean vector components.' },
                texture: {
                    signature: 'vec4 texture(sampler2D sampler, vec2 P)\nvec4 texture(samplerCube sampler, vec3 P)',
                    description: 'Samples texture at coordinates P with hardware-filtered mipmapping.'
                },
                textureLod: {
                    signature: 'vec4 textureLod(sampler2D sampler, vec2 P, float lod)',
                    description: 'Samples texture with explicit mipmap level of detail lod.'
                },
                textureSize: {
                    signature: 'ivec2 textureSize(sampler2D sampler, int lod)',
                    description: 'Retrieves dimensions of texture image at mipmap level lod.'
                },
                texelFetch: {
                    signature: 'vec4 texelFetch(sampler2D sampler, ivec2 P, int lod)',
                    description: 'Fetches single texel from texture without filtering using integer coordinates.'
                },
                dFdx: {
                    signature: 'genType dFdx(genType p)',
                    description: 'Partial derivative of p with respect to screen horizontal axis x.'
                },
                dFdy: {
                    signature: 'genType dFdy(genType p)',
                    description: 'Partial derivative of p with respect to screen vertical axis y.'
                },
                fwidth: {
                    signature: 'genType fwidth(genType p)',
                    description: 'Sum of absolute derivatives:\n`abs(dFdx(p)) + abs(dFdy(p))`\nIdeal for pixel-scale anti-aliasing.'
                },
                float: { signature: 'float', description: 'Single-precision 32-bit IEEE-754 floating point scalar.' },
                int: { signature: 'int', description: 'Signed 32-bit two\'s complement integer.' },
                uint: { signature: 'uint', description: 'Unsigned 32-bit integer.' },
                bool: { signature: 'bool', description: 'Boolean conditional type (`true` or `false`).' },
                vec2: { signature: 'vec2', description: '2D floating-point vector (`xy`, `rg`, `st`).' },
                vec3: { signature: 'vec3', description: '3D floating-point vector (`xyz`, `rgb`, `stp`).' },
                vec4: { signature: 'vec4', description: '4D floating-point vector (`xyzw`, `rgba`, `stpq`).' },
                mat2: { signature: 'mat2', description: '2x2 floating-point column-major matrix.' },
                mat3: { signature: 'mat3', description: '3x3 floating-point column-major matrix.' },
                mat4: { signature: 'mat4', description: '4x4 floating-point column-major matrix.' },
                sampler2D: { signature: 'sampler2D', description: 'Handle to a 2D texture unit.' },
                samplerCube: { signature: 'samplerCube', description: 'Handle to a cubemap texture unit.' },
                '#define': { signature: '#define NAME VALUE', description: 'Defines a preprocessor macro or constant value.' },
                '#undef': { signature: '#undef NAME', description: 'Undefines a previously declared preprocessor macro.' },
                '#ifdef': { signature: '#ifdef MACRO', description: 'Conditional compilation: executes block if `MACRO` is defined.' },
                '#ifndef': { signature: '#ifndef MACRO', description: 'Conditional compilation: executes block if `MACRO` is not defined.' },
                '#if': { signature: '#if CONDITION', description: 'Conditional compilation: executes block if expression is non-zero.' },
                '#elif': { signature: '#elif CONDITION', description: 'Alternative conditional branch.' },
                '#else': { signature: '#else', description: 'Default conditional branch.' },
                '#endif': { signature: '#endif', description: 'Closes a conditional compilation block.' },
                '#version': { signature: '#version 300 es', description: 'Specifies GLSL shading language version.' },
            };


            var f_get_line_count = function(source) {
                if (!source) return 0;
                if (typeof source.getLineCount === 'function') return source.getLineCount();
                if (typeof source.lineCount === 'function') return source.lineCount();
                if (typeof source.getValue === 'function') return source.getValue().split('\n').length;
                if (typeof source === 'string') return source.split('\n').length;
                return 0;
            };

            var f_get_line_content = function(source, lineNum) {
                if (!source || lineNum < 1) return '';
                if (typeof source.getLineContent === 'function') return source.getLineContent(lineNum);
                if (typeof source.getLine === 'function') return source.getLine(lineNum - 1) || '';
                if (typeof source.getValue === 'function') {
                    var lines = source.getValue().split('\n');
                    return lines[lineNum - 1] || '';
                }
                if (typeof source === 'string') {
                    var lines = source.split('\n');
                    return lines[lineNum - 1] || '';
                }
                return '';
            };

            var f_find_matching_brace_line = function(source, n_start_line, n_total_lines) {
                var n_depth = 0;
                var b_found_first = false;

                for (var lineIdx = n_start_line; lineIdx <= n_total_lines; lineIdx++) {
                    var s_line_str = f_get_line_content(source, lineIdx);
                    for (var charIdx = 0; charIdx < s_line_str.length; charIdx++) {
                        var ch = s_line_str.charAt(charIdx);
                        if (ch === '{') {
                            n_depth++;
                            b_found_first = true;
                        } else if (ch === '}') {
                            n_depth--;
                            if (b_found_first && n_depth === 0) {
                                return lineIdx;
                            }
                        }
                    }
                }
                return n_start_line;
            };

            var f_extract_preceding_doc = function(source, n_line_idx) {
                var a_doc_lines = [];
                for (var c = n_line_idx - 1; c >= 1; c--) {
                    var s_prev = f_get_line_content(source, c).trim();
                    if (!s_prev) {
                        break;
                    }
                    if (s_prev.indexOf('//') === 0) {
                        a_doc_lines.unshift(s_prev.replace(/^\/\/\s?/, ''));
                    } else if (s_prev.indexOf('*/') !== -1 || s_prev.indexOf('/*') !== -1 || s_prev.indexOf('*') === 0) {
                        a_doc_lines.unshift(s_prev.replace(/^(\/\*+|\*+|\*\/)\s?/, ''));
                    } else {
                        break;
                    }
                }
                return a_doc_lines.join('\n').trim();
            };

            var f_parse_glsl_symbols = function(source) {
                var n_line_count = f_get_line_count(source);
                var a_symbols = [];
                var o_def_map = {};

                var o_non_types = {
                    'return': 1, 'else': 1, 'case': 1, 'break': 1, 'continue': 1,
                    'discard': 1, 'if': 1, 'for': 1, 'while': 1, 'do': 1,
                    'switch': 1, 'default': 1
                };

                var o_symbol_kind = (window.monaco && window.monaco.languages && window.monaco.languages.SymbolKind) ? window.monaco.languages.SymbolKind : {
                    Function: 11,
                    Struct: 22,
                    Constant: 13,
                    Variable: 12
                };

                var o_fn_start_re = /^(\s*)([a-zA-Z_]\w*)\s+([a-zA-Z_]\w*)\s*\(/;
                var o_struct_re = /^(\s*)struct\s+([a-zA-Z_]\w*)\s*(\{)?/;
                var o_define_re = /^(\s*)#define\s+([a-zA-Z_]\w*)(?:\(([^)]*)\))?/;
                var o_const_re = /^(\s*)const\s+(?:[a-zA-Z_]\w*)\s+([a-zA-Z_]\w*)/;
                var o_global_var_re = /^(\s*)([a-zA-Z_]\w*)\s+([a-zA-Z_]\w*)\s*(?:=\s*[^;]+)?\s*;/;

                for (var i = 1; i <= n_line_count; i++) {
                    var s_line = f_get_line_content(source, i);
                    var s_trimmed = s_line.trim();

                    if (s_trimmed.indexOf('//') === 0 || s_trimmed.indexOf('/*') === 0) {
                        continue;
                    }

                    // Struct definitions
                    var o_match = s_line.match(o_struct_re);
                    if (o_match) {
                        var s_struct_name = o_match[2];
                        var n_start_col = s_line.indexOf(s_struct_name) + 1;
                        var n_end_col = n_start_col + s_struct_name.length;
                        var n_struct_end_line = f_find_matching_brace_line(source, i, n_line_count);
                        var s_struct_doc = f_extract_preceding_doc(source, i);

                        o_def_map[s_struct_name] = {
                            line: i,
                            startCol: n_start_col,
                            endCol: n_end_col,
                            kind: 'struct',
                            name: s_struct_name,
                            signature: 'struct ' + s_struct_name,
                            documentation: s_struct_doc
                        };

                        a_symbols.push({
                            name: s_struct_name,
                            detail: 'struct',
                            kind: o_symbol_kind.Struct,
                            range: {
                                startLineNumber: i,
                                startColumn: 1,
                                endLineNumber: n_struct_end_line,
                                endColumn: (source.getLineMaxColumn ? source.getLineMaxColumn(n_struct_end_line) : (f_get_line_content(source, n_struct_end_line).length + 1))
                            },
                            selectionRange: {
                                startLineNumber: i,
                                startColumn: n_start_col,
                                endLineNumber: i,
                                endColumn: n_end_col
                            }
                        });
                        continue;
                    }

                    // #define macros
                    o_match = s_line.match(o_define_re);
                    if (o_match) {
                        var s_macro_name = o_match[2];
                        var n_macro_start_col = s_line.indexOf(s_macro_name) + 1;
                        var n_macro_end_col = n_macro_start_col + s_macro_name.length;
                        var s_macro_doc = f_extract_preceding_doc(source, i);

                        o_def_map[s_macro_name] = {
                            line: i,
                            startCol: n_macro_start_col,
                            endCol: n_macro_end_col,
                            kind: 'macro',
                            name: s_macro_name,
                            signature: s_trimmed,
                            documentation: s_macro_doc
                        };

                        a_symbols.push({
                            name: s_macro_name,
                            detail: o_match[3] ? '(' + o_match[3] + ')' : 'macro',
                            kind: o_symbol_kind.Constant,
                            range: {
                                startLineNumber: i,
                                startColumn: 1,
                                endLineNumber: i,
                                endColumn: (source.getLineMaxColumn ? source.getLineMaxColumn(i) : (s_line.length + 1))
                            },
                            selectionRange: {
                                startLineNumber: i,
                                startColumn: n_macro_start_col,
                                endLineNumber: i,
                                endColumn: n_macro_end_col
                            }
                        });
                        continue;
                    }

                    // const definitions
                    o_match = s_line.match(o_const_re);
                    if (o_match) {
                        var s_const_name = o_match[2];
                        var n_const_start = s_line.indexOf(s_const_name) + 1;
                        var n_const_end = n_const_start + s_const_name.length;
                        var s_const_doc = f_extract_preceding_doc(source, i);

                        o_def_map[s_const_name] = {
                            line: i,
                            startCol: n_const_start,
                            endCol: n_const_end,
                            kind: 'const',
                            name: s_const_name,
                            signature: s_trimmed.replace(/;.*$/, ''),
                            documentation: s_const_doc
                        };

                        a_symbols.push({
                            name: s_const_name,
                            detail: 'const',
                            kind: o_symbol_kind.Constant,
                            range: {
                                startLineNumber: i,
                                startColumn: 1,
                                endLineNumber: i,
                                endColumn: (source.getLineMaxColumn ? source.getLineMaxColumn(i) : (s_line.length + 1))
                            },
                            selectionRange: {
                                startLineNumber: i,
                                startColumn: n_const_start,
                                endLineNumber: i,
                                endColumn: n_const_end
                            }
                        });
                        continue;
                    }

                    // Function definitions
                    var o_fn_match = s_line.match(o_fn_start_re);
                    if (o_fn_match) {
                        var s_ret_type = o_fn_match[2];
                        var s_fn_name = o_fn_match[3];

                        if (!o_non_types[s_ret_type] && !o_non_types[s_fn_name]) {
                            var s_params = '';
                            var b_fn_valid = false;
                            var n_closing_line = i;

                            if (s_line.indexOf(')') !== -1) {
                                var n_paren_open = s_line.indexOf('(');
                                var n_paren_close = s_line.indexOf(')', n_paren_open);
                                s_params = s_line.substring(n_paren_open + 1, n_paren_close).trim();
                                b_fn_valid = true;
                            } else {
                                var a_param_chunks = [s_line.substring(s_line.indexOf('(') + 1)];
                                for (var m = i + 1; m <= Math.min(n_line_count, i + 8); m++) {
                                    var s_m_line = f_get_line_content(source, m);
                                    var n_close_idx = s_m_line.indexOf(')');
                                    if (n_close_idx !== -1) {
                                        a_param_chunks.push(s_m_line.substring(0, n_close_idx));
                                        n_closing_line = m;
                                        b_fn_valid = true;
                                        break;
                                    } else {
                                        a_param_chunks.push(s_m_line);
                                    }
                                }
                                if (b_fn_valid) {
                                    s_params = a_param_chunks.join(' ').replace(/\s+/g, ' ').trim();
                                }
                            }

                            if (b_fn_valid) {
                                var s_end_line = f_get_line_content(source, n_closing_line).trim();
                                if (s_end_line.charAt(s_end_line.length - 1) !== ';') {
                                    var b_has_brace = (s_end_line.indexOf('{') !== -1);
                                    if (!b_has_brace) {
                                        for (var k = n_closing_line + 1; k <= Math.min(n_line_count, n_closing_line + 5); k++) {
                                            var s_next_trimmed = f_get_line_content(source, k).trim();
                                            if (!s_next_trimmed) continue;
                                            if (s_next_trimmed.indexOf('{') === 0) {
                                                b_has_brace = true;
                                            }
                                            break;
                                        }
                                    }

                                    if (b_has_brace) {
                                        var n_fn_start = s_line.indexOf(s_fn_name) + 1;
                                        var n_fn_end = n_fn_start + s_fn_name.length;
                                        var n_fn_end_line = f_find_matching_brace_line(source, n_closing_line, n_line_count);
                                        var s_fn_doc = f_extract_preceding_doc(source, i);
                                        var s_fn_sig = s_ret_type + ' ' + s_fn_name + '(' + s_params + ')';

                                        o_def_map[s_fn_name] = {
                                            line: i,
                                            startCol: n_fn_start,
                                            endCol: n_fn_end,
                                            kind: 'function',
                                            retType: s_ret_type,
                                            name: s_fn_name,
                                            params: s_params,
                                            signature: s_fn_sig,
                                            documentation: s_fn_doc
                                        };

                                        a_symbols.push({
                                            name: s_fn_name,
                                            detail: s_ret_type + ' (' + s_params + ')',
                                            kind: o_symbol_kind.Function,
                                            range: {
                                                startLineNumber: i,
                                                startColumn: 1,
                                                endLineNumber: n_fn_end_line,
                                                endColumn: (source.getLineMaxColumn ? source.getLineMaxColumn(n_fn_end_line) : (f_get_line_content(source, n_fn_end_line).length + 1))
                                            },
                                            selectionRange: {
                                                startLineNumber: i,
                                                startColumn: n_fn_start,
                                                endLineNumber: i,
                                                endColumn: n_fn_end
                                            }
                                        });
                                        continue;
                                    }
                                }
                            }
                        }
                    }

                    // Global variable definitions
                    var o_var_match = s_line.match(o_global_var_re);
                    if (o_var_match) {
                        var s_var_type = o_var_match[2];
                        var s_var_name = o_var_match[3];
                        if (!o_non_types[s_var_type] && !o_non_types[s_var_name] && !o_def_map[s_var_name]) {
                            var n_var_start = s_line.indexOf(s_var_name) + 1;
                            var n_var_end = n_var_start + s_var_name.length;
                            var s_var_doc = f_extract_preceding_doc(source, i);

                            o_def_map[s_var_name] = {
                                line: i,
                                startCol: n_var_start,
                                endCol: n_var_end,
                                kind: 'variable',
                                name: s_var_name,
                                signature: s_trimmed.replace(/;.*$/, ''),
                                documentation: s_var_doc
                            };

                            a_symbols.push({
                                name: s_var_name,
                                detail: s_var_type,
                                kind: o_symbol_kind.Variable,
                                range: {
                                    startLineNumber: i,
                                    startColumn: 1,
                                    endLineNumber: i,
                                    endColumn: (source.getLineMaxColumn ? source.getLineMaxColumn(i) : (s_line.length + 1))
                                },
                                selectionRange: {
                                    startLineNumber: i,
                                    startColumn: n_var_start,
                                    endLineNumber: i,
                                    endColumn: n_var_end
                                }
                            });
                        }
                    }
                }

                return { symbols: a_symbols, defMap: o_def_map };
            };

            var o_symbols_cache = {};
            var f_get_parsed_symbols = function(source) {
                if (!source) return { symbols: [], defMap: {} };
                var s_key = (source.id) || (source.uri ? source.uri.toString() : '');
                var n_version = typeof source.getVersionId === 'function' ? source.getVersionId() : 0;
                if (!s_key) {
                    s_key = (typeof source.getValue === 'function') ? ('doc_' + source.getValue().length) : 'default';
                    n_version = (typeof source.getValue === 'function') ? source.getValue().length : 0;
                }
                if (o_symbols_cache[s_key] && o_symbols_cache[s_key].version === n_version) {
                    return o_symbols_cache[s_key].data;
                }
                var o_data = f_parse_glsl_symbols(source);
                o_symbols_cache[s_key] = { version: n_version, data: o_data };
                return o_data;
            };

            var f_find_symbol_definition = function(model, s_target) {
                var o_parsed = f_get_parsed_symbols(model);
                if (o_parsed.defMap[s_target]) {
                    return { def: o_parsed.defMap[s_target], model: model, isCurrentModel: true };
                }

                if (window.gShaderToy && Array.isArray(window.gShaderToy.mPass)) {
                    for (var p = 0; p < window.gShaderToy.mPass.length; p++) {
                        var o_pass = window.gShaderToy.mPass[p];
                        if (o_pass && o_pass.mDocs && o_pass.mDocs !== model) {
                            var o_other_parsed = f_get_parsed_symbols(o_pass.mDocs);
                            if (o_other_parsed.defMap[s_target]) {
                                return { def: o_other_parsed.defMap[s_target], model: o_pass.mDocs, isCurrentModel: false, passIndex: p };
                            }
                        }
                    }
                }

                return null;
            };

            var f_find_local_definition = function(model, position, s_target) {
                if (!model || !position || !s_target) return null;
                var o_local_re = new RegExp('\\b([a-zA-Z_]\\w*)\\s+([a-zA-Z_]\\w*\\s*,\\s*)*\\b' + s_target + '\\b');
                for (var i = position.lineNumber; i >= 1; i--) {
                    var s_current_line = f_get_line_content(model, i);
                    var o_match = s_current_line.match(o_local_re);
                    if (o_match) {
                        var n_col = s_current_line.indexOf(s_target) + 1;
                        if (n_col > 0) {
                            var s_type = o_match[1];
                            var b_is_fn = /^\s*(?:void|bool|int|uint|float|vec[234]|mat[234])\s+[a-zA-Z_]\w*\s*\(/.test(s_current_line);
                            var s_sig = (b_is_fn ? '(parameter) ' : '(local variable) ') + s_type + ' ' + s_target;
                            return {
                                line: i,
                                startCol: n_col,
                                endCol: n_col + s_target.length,
                                signature: s_sig
                            };
                        }
                    }
                    if (/^\s*(?:void|bool|int|uint|float|vec[234]|mat[234])\s+[a-zA-Z_]\w*\s*\(/.test(s_current_line)) {
                        break;
                    }
                }
                return null;
            };

            monaco.languages.registerHoverProvider('glsl', {
                provideHover: function(model, position) {
                    var o_word = model.getWordAtPosition(position);
                    if (!o_word || !o_word.word) {
                        return null;
                    }

                    var s_line_content = model.getLineContent(position.lineNumber);
                    var s_word = o_word.word;

                    if (s_word.charAt(0) !== '#' && o_word.startColumn > 1 && s_line_content.charAt(o_word.startColumn - 2) === '#') {
                        s_word = '#' + s_word;
                    }

                    var o_doc = o_glsl_docs[s_word];
                    var o_range = {
                        startLineNumber: position.lineNumber,
                        endLineNumber: position.lineNumber,
                        startColumn: o_word.startColumn,
                        endColumn: o_word.endColumn
                    };

                    if (!o_doc) {
                        if (o_word.startColumn > 1 && s_line_content.charAt(o_word.startColumn - 2) === '.') {
                            var b_is_pos = /^[xyzw]+$/.test(s_word);
                            var b_is_col = /^[rgba]+$/.test(s_word);
                            var b_is_tex = /^[stpq]+$/.test(s_word);
                            if (b_is_pos || b_is_col || b_is_tex) {
                                var s_type = s_word.length === 1 ? 'float' : ('vec' + s_word.length);
                                return {
                                    range: o_range,
                                    contents: [
                                        { value: '```glsl\n(property) ' + s_type + ' .' + s_word + '\n```' },
                                        { value: '**Vector Swizzle**: selects components `.' + s_word + '` as a `' + s_type + '`.' }
                                    ]
                                };
                            }
                        }

                        // Check user-defined functions, structs, macros, consts
                        var o_user_sym = f_find_symbol_definition(model, s_word);
                        if (o_user_sym) {
                            var o_user_def = o_user_sym.def;
                            var a_user_contents = [
                                { value: '```glsl\n' + o_user_def.signature + '\n```' }
                            ];
                            if (o_user_def.documentation) {
                                a_user_contents.push({ value: o_user_def.documentation });
                            }
                            return {
                                range: o_range,
                                contents: a_user_contents
                            };
                        }

                        // Check local variable or parameter in current scope
                        var o_local = f_find_local_definition(model, position, s_word);
                        if (o_local) {
                            return {
                                range: o_range,
                                contents: [
                                    { value: '```glsl\n' + o_local.signature + '\n```' }
                                ]
                            };
                        }

                        return null;
                    }

                    var a_contents = [];
                    var s_sig = o_doc.signature;
                    if (/^iChannel[0-3]$/.test(s_word) && self && self.getChannelSamplerType) {
                        var n_ch_num = parseInt(s_word.replace('iChannel', ''), 10);
                        var s_dyn_type = self.getChannelSamplerType(n_ch_num, model.getValue());
                        if (s_dyn_type) {
                            s_sig = 'uniform ' + s_dyn_type + ' ' + s_word + ';';
                        }
                    }
                    if (s_sig) {
                        a_contents.push({ value: '```glsl\n' + s_sig + '\n```' });
                    }
                    if (o_doc.description) {
                        a_contents.push({ value: o_doc.description });
                    }

                    return {
                        range: o_range,
                        contents: a_contents
                    };
                }
            });

            var o_signatures = {
                vec2: [
                    { label: 'vec2(float x, float y)', documentation: 'Constructs a 2D vector from x and y components.', parameters: [{ label: 'float x' }, { label: 'float y' }] },
                    { label: 'vec2(float s)', documentation: 'Constructs a 2D vector with both components initialized to scalar s.', parameters: [{ label: 'float s' }] }
                ],
                vec3: [
                    { label: 'vec3(float x, float y, float z)', documentation: 'Constructs a 3D vector from x, y, and z components.', parameters: [{ label: 'float x' }, { label: 'float y' }, { label: 'float z' }] },
                    { label: 'vec3(vec2 xy, float z)', documentation: 'Constructs a 3D vector from 2D vector xy and float z.', parameters: [{ label: 'vec2 xy' }, { label: 'float z' }] },
                    { label: 'vec3(float s)', documentation: 'Constructs a 3D vector with all components initialized to scalar s.', parameters: [{ label: 'float s' }] }
                ],
                vec4: [
                    { label: 'vec4(float x, float y, float z, float w)', documentation: 'Constructs a 4D vector from x, y, z, and w components.', parameters: [{ label: 'float x' }, { label: 'float y' }, { label: 'float z' }, { label: 'float w' }] },
                    { label: 'vec4(vec3 xyz, float w)', documentation: 'Constructs a 4D vector from 3D vector xyz and float w.', parameters: [{ label: 'vec3 xyz' }, { label: 'float w' }] },
                    { label: 'vec4(vec2 xy, vec2 zw)', documentation: 'Constructs a 4D vector from two 2D vectors xy and zw.', parameters: [{ label: 'vec2 xy' }, { label: 'vec2 zw' }] },
                    { label: 'vec4(vec2 xy, float z, float w)', documentation: 'Constructs a 4D vector from 2D vector xy and floats z, w.', parameters: [{ label: 'vec2 xy' }, { label: 'float z' }, { label: 'float w' }] },
                    { label: 'vec4(float s)', documentation: 'Constructs a 4D vector with all components initialized to scalar s.', parameters: [{ label: 'float s' }] }
                ],
                mat2: [
                    { label: 'mat2(float m00, float m01, float m10, float m11)', documentation: 'Constructs a 2x2 column-major matrix from 4 floats.', parameters: [{ label: 'float m00' }, { label: 'float m01' }, { label: 'float m10' }, { label: 'float m11' }] },
                    { label: 'mat2(vec2 col0, vec2 col1)', documentation: 'Constructs a 2x2 matrix from two column vectors.', parameters: [{ label: 'vec2 col0' }, { label: 'vec2 col1' }] },
                    { label: 'mat2(float diag)', documentation: 'Constructs a 2x2 diagonal matrix.', parameters: [{ label: 'float diag' }] }
                ],
                mat3: [
                    { label: 'mat3(vec3 col0, vec3 col1, vec3 col2)', documentation: 'Constructs a 3x3 matrix from three column vectors.', parameters: [{ label: 'vec3 col0' }, { label: 'vec3 col1' }, { label: 'vec3 col2' }] },
                    { label: 'mat3(float diag)', documentation: 'Constructs a 3x3 diagonal matrix.', parameters: [{ label: 'float diag' }] }
                ],
                mat4: [
                    { label: 'mat4(vec4 col0, vec4 col1, vec4 col2, vec4 col3)', documentation: 'Constructs a 4x4 matrix from four column vectors.', parameters: [{ label: 'vec4 col0' }, { label: 'vec4 col1' }, { label: 'vec4 col2' }, { label: 'vec4 col3' }] },
                    { label: 'mat4(float diag)', documentation: 'Constructs a 4x4 diagonal matrix.', parameters: [{ label: 'float diag' }] }
                ]
            };

            for (var s_fn_key in o_glsl_docs) {
                if (Object.prototype.hasOwnProperty.call(o_glsl_docs, s_fn_key)) {
                    var o_fn_doc = o_glsl_docs[s_fn_key];
                    if (o_fn_doc.signature && o_fn_doc.signature.indexOf('(') !== -1) {
                        var a_fn_lines = o_fn_doc.signature.split('\n');
                        var a_fn_sigs = [];
                        for (var n_line_idx = 0; n_line_idx < a_fn_lines.length; n_line_idx++) {
                            var s_sig_line = a_fn_lines[n_line_idx].trim();
                            var o_sig_match = s_sig_line.match(/^(.+?\b([a-zA-Z0-9_]+))\s*\((.*)\)$/);
                            if (o_sig_match) {
                                var s_params_str = o_sig_match[3].trim();
                                var a_parsed_params = [];
                                if (s_params_str.length > 0) {
                                    var a_raw_params = s_params_str.split(',');
                                    for (var p = 0; p < a_raw_params.length; p++) {
                                        a_parsed_params.push({
                                            label: a_raw_params[p].trim()
                                        });
                                    }
                                }
                                a_fn_sigs.push({
                                    label: s_sig_line,
                                    documentation: o_fn_doc.description,
                                    parameters: a_parsed_params
                                });
                            }
                        }
                        if (a_fn_sigs.length > 0) {
                            o_signatures[s_fn_key] = a_fn_sigs;
                        }
                    }
                }
            }

            function f_find_function_call(s_text) {
                var n_depth = 0;
                var n_bracket_depth = 0;
                var n_param_index = 0;
                var i = s_text.length - 1;

                for (; i >= 0; i--) {
                    var c = s_text.charAt(i);
                    if (c === ';' || c === '{' || c === '}') {
                        return null;
                    }
                    if (c === ')') {
                        n_depth++;
                    } else if (c === '(') {
                        if (n_depth > 0) {
                            n_depth--;
                        } else {
                            break;
                        }
                    } else if (c === ']') {
                        n_bracket_depth++;
                    } else if (c === '[') {
                        if (n_bracket_depth > 0) {
                            n_bracket_depth--;
                        }
                    } else if (c === ',' && n_depth === 0 && n_bracket_depth === 0) {
                        n_param_index++;
                    }
                }

                if (i < 0) {
                    return null;
                }

                var j = i - 1;
                while (j >= 0 && /\s/.test(s_text.charAt(j))) {
                    j--;
                }
                var n_end = j + 1;
                while (j >= 0 && /[a-zA-Z0-9_]/.test(s_text.charAt(j))) {
                    j--;
                }
                var s_fn_name = s_text.substring(j + 1, n_end);
                if (!s_fn_name) {
                    return null;
                }

                return {
                    functionName: s_fn_name,
                    activeParameter: n_param_index
                };
            }

            monaco.languages.registerSignatureHelpProvider('glsl', {
                signatureHelpTriggerCharacters: ['(', ','],
                signatureHelpRetriggerCharacters: [','],
                provideSignatureHelp: function(model, position) {
                    var s_line_before_cursor = model.getLineContent(position.lineNumber).substring(0, position.column - 1);
                    if (s_line_before_cursor.indexOf('//') !== -1) {
                        return null;
                    }

                    var n_start_line = Math.max(1, position.lineNumber - 4);
                    var s_text = model.getValueInRange({
                        startLineNumber: n_start_line,
                        startColumn: 1,
                        endLineNumber: position.lineNumber,
                        endColumn: position.column
                    });

                    var o_call = f_find_function_call(s_text);
                    if (!o_call) {
                        return null;
                    }

                    var a_sigs = o_signatures[o_call.functionName];
                    if (!a_sigs || a_sigs.length === 0) {
                        var o_user_fn = f_find_symbol_definition(model, o_call.functionName);
                        if (o_user_fn && o_user_fn.def.kind === 'function') {
                            var s_raw_params = o_user_fn.def.params;
                            var a_params = [];
                            if (s_raw_params) {
                                var a_split = s_raw_params.split(',');
                                for (var sp = 0; sp < a_split.length; sp++) {
                                    var s_p = a_split[sp].trim();
                                    if (s_p) {
                                        a_params.push({ label: s_p });
                                    }
                                }
                            }
                            a_sigs = [{
                                label: o_user_fn.def.signature,
                                documentation: o_user_fn.def.documentation || '',
                                parameters: a_params
                            }];
                        }
                    }

                    if (!a_sigs || a_sigs.length === 0) {
                        return null;
                    }

                    var n_active_sig = 0;
                    for (var s = 0; s < a_sigs.length; s++) {
                        if (a_sigs[s].parameters.length > o_call.activeParameter) {
                            n_active_sig = s;
                            break;
                        }
                    }

                    return {
                        value: {
                            signatures: a_sigs,
                            activeSignature: n_active_sig,
                            activeParameter: o_call.activeParameter
                        },
                        dispose: function() {}
                    };
                }
            });

            monaco.languages.registerDocumentSymbolProvider('glsl', {
                provideDocumentSymbols: function(model) {
                    var o_parsed = f_get_parsed_symbols(model);
                    return o_parsed.symbols;
                }
            });

            monaco.languages.registerDefinitionProvider('glsl', {
                provideDefinition: function(model, position) {
                    var o_word = model.getWordAtPosition(position);
                    if (!o_word || !o_word.word) {
                        return null;
                    }
                    var s_target = o_word.word;
                    var o_user_sym = f_find_symbol_definition(model, s_target);

                    if (o_user_sym && o_user_sym.isCurrentModel && model.uri) {
                        var o_def = o_user_sym.def;
                        return {
                            uri: model.uri,
                            range: {
                                startLineNumber: o_def.line,
                                startColumn: o_def.startCol,
                                endLineNumber: o_def.line,
                                endColumn: o_def.endCol
                            }
                        };
                    }

                    var o_local = f_find_local_definition(model, position, s_target);
                    if (o_local && model.uri) {
                        return {
                            uri: model.uri,
                            range: {
                                startLineNumber: o_local.line,
                                startColumn: o_local.startCol,
                                endLineNumber: o_local.line,
                                endColumn: o_local.endCol
                            }
                        };
                    }

                    return null;
                }
            });
        },

        handleErrors: function(errors, isError, errorStr, fromScript, editor, n_header_offset) {
            var o_editor = editor || this.o_editor_monaco;
            if (!o_editor || !o_editor.getModel) {
                return;
            }
            var o_model = o_editor.getModel();
            if (!o_model) {
                return;
            }

            if (!isError) {
                window.monaco.editor.setModelMarkers(o_model, 'owner', []);
                window.monaco.editor.setModelMarkers(o_model, 'shadertoy', []);
                return;
            }

            var a_monaco_markers = [];
            var n_total_lines = o_model.getLineCount();

            if (Array.isArray(errors) && errors.length > 0) {
                for (var i = 0; i < errors.length; i++) {
                    var shError = errors[i];
                    if (!shError) {
                        continue;
                    }

                    var n_line = -1;
                    if (shError.line) {
                        if (typeof shError.line.lineNo === 'function') {
                            n_line = shError.line.lineNo() + 1;
                        } else if (typeof shError.line === 'number') {
                            n_line = shError.line + 1;
                        } else if (window.gShaderToy && window.gShaderToy.mCodeEditor && typeof window.gShaderToy.mCodeEditor.getLineNumber === 'function') {
                            n_line = window.gShaderToy.mCodeEditor.getLineNumber(shError.line) + 1;
                        } else if (shError.line.parent && Array.isArray(shError.line.parent.lines)) {
                            var n_idx = shError.line.parent.lines.indexOf(shError.line);
                            if (n_idx !== -1) {
                                n_line = n_idx + 1;
                            }
                        }
                    }

                    var s_msg = '';
                    if (shError.node && shError.node.textContent) {
                        s_msg = shError.node.textContent.trim();
                    } else if (shError.text) {
                        s_msg = shError.text.trim();
                    }

                    if (n_line > 0) {
                        n_line = Math.max(1, Math.min(n_line, n_total_lines));
                        var s_line_text = o_model.getLineContent(n_line);
                        var n_start_col = 1;
                        var n_end_col = s_line_text.length + 1;

                        var o_token_match = s_msg.match(/['"]([^'"]+)['"]/);
                        if (o_token_match && o_token_match[1]) {
                            var s_token = o_token_match[1];
                            var n_token_idx = s_line_text.indexOf(s_token);
                            if (n_token_idx !== -1) {
                                n_start_col = n_token_idx + 1;
                                n_end_col = n_token_idx + 1 + s_token.length;
                            } else if (s_token === 'assign' || /cannot convert/i.test(s_msg) || /dimension mismatch/i.test(s_msg)) {
                                var n_eq_pos = s_line_text.indexOf('=');
                                if (n_eq_pos !== -1) {
                                    n_start_col = n_eq_pos + 1;
                                    n_end_col = n_eq_pos + 2;
                                } else {
                                    var n_first_non_ws = o_model.getLineFirstNonWhitespaceColumn(n_line);
                                    if (n_first_non_ws > 0) {
                                        n_start_col = n_first_non_ws;
                                    }
                                }
                            } else {
                                var n_first_non_ws = o_model.getLineFirstNonWhitespaceColumn(n_line);
                                if (n_first_non_ws > 0) {
                                    n_start_col = n_first_non_ws;
                                }
                            }
                        } else {
                            var n_non_ws = o_model.getLineFirstNonWhitespaceColumn(n_line);
                            if (n_non_ws > 0) {
                                n_start_col = n_non_ws;
                            }
                        }

                        if (n_end_col <= n_start_col) {
                            n_end_col = n_start_col + 1;
                        }

                        var b_is_warn = s_msg.toLowerCase().indexOf('warning') !== -1;
                        a_monaco_markers.push({
                            startLineNumber: n_line,
                            startColumn: n_start_col,
                            endLineNumber: n_line,
                            endColumn: n_end_col,
                            message: s_msg || errorStr,
                            severity: b_is_warn ? 4 : 8
                        });
                    }
                }
            }

            if (a_monaco_markers.length === 0 && typeof errorStr === 'string' && errorStr.length > 0) {
                var a_err_lines = errorStr.split('\n');
                var o_err_re = /^(ERROR|WARNING):\s*(?:\d+:)?(\d+)(?:\((\d+)\))?:\s*(.*)$/i;

                for (var j = 0; j < a_err_lines.length; j++) {
                    var s_raw_line = a_err_lines[j].trim();
                    var o_match = s_raw_line.match(o_err_re);
                    if (o_match) {
                        var s_sev = o_match[1].toUpperCase();
                        var n_parsed_line = parseInt(o_match[2], 10);
                        var n_parsed_col = o_match[3] ? parseInt(o_match[3], 10) : null;
                        var s_detail = o_match[4] ? o_match[4].trim() : s_raw_line;

                        if (typeof n_header_offset === 'number') {
                            n_parsed_line = n_parsed_line - n_header_offset;
                        }

                        if (n_parsed_line < 1 || n_parsed_line > n_total_lines) {
                            continue;
                        }

                        var s_line_content = o_model.getLineContent(n_parsed_line);
                        var n_sc = 1;
                        var n_ec = s_line_content.length + 1;

                        if (n_parsed_col !== null && n_parsed_col > 0 && n_parsed_col <= s_line_content.length + 1) {
                            n_sc = n_parsed_col;
                            n_ec = Math.min(s_line_content.length + 1, n_parsed_col + 1);
                        } else {
                            var o_t_match = s_detail.match(/['"]([^'"]+)['"]/);
                            if (o_t_match && o_t_match[1]) {
                                var s_raw_token = o_t_match[1];
                                var n_pos = s_line_content.indexOf(s_raw_token);
                                if (n_pos !== -1) {
                                    n_sc = n_pos + 1;
                                    n_ec = n_pos + 1 + s_raw_token.length;
                                } else if (s_raw_token === 'assign' || /cannot convert/i.test(s_detail) || /dimension mismatch/i.test(s_detail)) {
                                    var n_eq_idx = s_line_content.indexOf('=');
                                    if (n_eq_idx !== -1) {
                                        n_sc = n_eq_idx + 1;
                                        n_ec = n_eq_idx + 2;
                                    } else {
                                        var n_first_nw = o_model.getLineFirstNonWhitespaceColumn(n_parsed_line);
                                        if (n_first_nw > 0) {
                                            n_sc = n_first_nw;
                                        }
                                    }
                                } else {
                                    var n_first_nw = o_model.getLineFirstNonWhitespaceColumn(n_parsed_line);
                                    if (n_first_nw > 0) {
                                        n_sc = n_first_nw;
                                    }
                                }
                            } else {
                                var n_nw = o_model.getLineFirstNonWhitespaceColumn(n_parsed_line);
                                if (n_nw > 0) {
                                    n_sc = n_nw;
                                }
                            }
                        }

                        if (n_ec <= n_sc) {
                            n_ec = n_sc + 1;
                        }

                        a_monaco_markers.push({
                            startLineNumber: n_parsed_line,
                            startColumn: n_sc,
                            endLineNumber: n_parsed_line,
                            endColumn: n_ec,
                            message: s_detail || s_raw_line,
                            severity: (s_sev === 'WARNING' ? 4 : 8)
                        });
                    }
                }
            }

            window.monaco.editor.setModelMarkers(o_model, 'owner', []);
            window.monaco.editor.setModelMarkers(o_model, 'shadertoy', a_monaco_markers);
        },

        getChannelSamplerType: function(n_ch, s_user_code) {
            var n_active_id = (window.gShaderToy && typeof window.gShaderToy.mActiveDoc === 'number')
                ? window.gShaderToy.mActiveDoc
                : 0;

            var a_passes = (window.gShaderToy && window.gShaderToy.mEffect && window.gShaderToy.mEffect.mPasses) || [];
            var o_effect_pass = a_passes[n_active_id];
            var o_doc_pass = window.gShaderToy && window.gShaderToy.mPass && window.gShaderToy.mPass[n_active_id];
            var o_pass = o_effect_pass || o_doc_pass;

            if (o_pass) {
                if (typeof o_pass.mHeader === 'string') {
                    var o_hdr_match = o_pass.mHeader.match(new RegExp('uniform\\s+(samplerCube|sampler3D|sampler2D)\\s+iChannel' + n_ch + ';'));
                    if (o_hdr_match && o_hdr_match[1]) {
                        return o_hdr_match[1];
                    }
                }

                var f_get_inputs = function(p) {
                    return p ? (typeof p.GetInputs === 'function' ? p.GetInputs() : p.mInputs) : null;
                };
                var a_inputs = f_get_inputs(o_pass) || f_get_inputs(o_doc_pass) || f_get_inputs(o_effect_pass);
                if (Array.isArray(a_inputs) && a_inputs[n_ch]) {
                    var o_input = a_inputs[n_ch];
                    var s_type = (o_input.mType || (o_input.mInfo && o_input.mInfo.mType) || o_input.type || '').toLowerCase();
                    if (s_type === 'cubemap' || s_type === 'cube') {
                        return 'samplerCube';
                    }
                    if (s_type === 'volume' || s_type === '3d') {
                        return 'sampler3D';
                    }
                    if (typeof o_input.mSrc === 'string') {
                        if (/cube/i.test(o_input.mSrc)) {
                            return 'samplerCube';
                        }
                        if (/volume/i.test(o_input.mSrc)) {
                            return 'sampler3D';
                        }
                    }
                }
            }

            if (typeof s_user_code === 'string') {
                var o_cube_usage = new RegExp('\\b(?:textureCube\\s*\\(\\s*iChannel' + n_ch + '\\b|texture(?:Lod)?\\s*\\(\\s*iChannel' + n_ch + '\\s*,\\s*(?:reflect|refract|normalize|vec3|[a-zA-Z0-9_]+\\.(?:xyz|rgb)))');
                if (o_cube_usage.test(s_user_code)) {
                    return 'samplerCube';
                }
            }

            return 'sampler2D';
        },

        getGlContext: function() {
            if (window.gShaderToy && window.gShaderToy.mEffect && window.gShaderToy.mEffect.mGLContext) {
                return window.gShaderToy.mEffect.mGLContext;
            }
            if (!this.o_gl_context) {
                var o_canvas = document.createElement('canvas');
                this.o_gl_context = o_canvas.getContext('webgl2') || o_canvas.getContext('webgl');
            }
            return this.o_gl_context;
        },

        validateShaderLive: function(editor) {
            var o_editor = editor || this.o_editor_monaco;
            if (!o_editor || !o_editor.getModel) {
                return;
            }
            var o_model = o_editor.getModel();
            if (!o_model || o_model.isDisposed()) {
                return;
            }

            var gl = this.getGlContext();
            if (!gl) {
                return;
            }

            var s_user_code = o_model.getValue();
            if (!s_user_code || s_user_code.trim().length === 0) {
                window.monaco.editor.setModelMarkers(o_model, 'owner', []);
                window.monaco.editor.setModelMarkers(o_model, 'shadertoy', []);
                return;
            }

            var s_common_code = '';
            var o_common_img = document.querySelector("img[src='/img/common.png']");
            if (o_common_img && o_common_img.parentNode && o_common_img.parentNode.id) {
                var n_common_id = parseInt(o_common_img.parentNode.id.replace(/\D/g, ''), 10);
                if (!isNaN(n_common_id) && window.gShaderToy && window.gShaderToy.mActiveDoc !== n_common_id && window.gShaderToy.mPass && window.gShaderToy.mPass[n_common_id]) {
                    s_common_code = self.getPassDocText(n_common_id) + '\n';
                }
            }

            var s_ch0 = this.getChannelSamplerType(0, s_user_code);
            var s_ch1 = this.getChannelSamplerType(1, s_user_code);
            var s_ch2 = this.getChannelSamplerType(2, s_user_code);
            var s_ch3 = this.getChannelSamplerType(3, s_user_code);

            var a_header_parts = [
                '#version 300 es',
                'precision highp float;',
                'precision highp int;',
                '#define texture2D texture',
                '#define textureCube texture',
                '#define textureLod textureLod',
                'uniform vec3 iResolution;',
                'uniform float iTime;',
                'uniform float iTimeDelta;',
                'uniform float iFrameRate;',
                'uniform int iFrame;',
                'uniform float iChannelTime[4];',
                'uniform vec3 iChannelResolution[4];',
                'uniform vec4 iMouse;',
                'uniform vec4 iDate;',
                'uniform float iSampleRate;',
                'uniform ' + s_ch0 + ' iChannel0;',
                'uniform ' + s_ch1 + ' iChannel1;',
                'uniform ' + s_ch2 + ' iChannel2;',
                'uniform ' + s_ch3 + ' iChannel3;',
                'out vec4 fragColor;',
                '#define gl_FragColor fragColor'
            ];

            var s_base_header = a_header_parts.join('\n') + '\n';
            var s_full_header = s_base_header + (s_common_code ? s_common_code : '');
            var n_header_lines = s_full_header.split('\n').length - 1;

            var s_footer = '';
            if (s_user_code.indexOf('mainImage') !== -1) {
                s_footer = '\nvoid main() { mainImage(fragColor, gl_FragCoord.xy); }\n';
            } else if (s_user_code.indexOf('mainSound') !== -1) {
                s_footer = '\nvoid main() { mainSound(iTime); }\n';
            } else {
                s_footer = '\nvoid main() { fragColor = vec4(0.0); }\n';
            }

            var s_full_shader = s_full_header + s_user_code + s_footer;

            var o_shader = null;
            try {
                o_shader = gl.createShader(gl.FRAGMENT_SHADER);
                gl.shaderSource(o_shader, s_full_shader);

                var n_compile_start = window.performance ? window.performance.now() : Date.now();
                gl.compileShader(o_shader);
                var n_compile_end = window.performance ? window.performance.now() : Date.now();
                var n_compile_duration = n_compile_end - n_compile_start;

                if (n_compile_duration > 35) {
                    this.n_live_debounce_ms = 2500;
                    if (n_compile_duration > 75) {
                        this.b_live_validation_throttled = true;
                    }
                } else if (this.n_live_debounce_ms > 800 && n_compile_duration < 20) {
                    this.n_live_debounce_ms = 800;
                    this.b_live_validation_throttled = false;
                }

                var b_ok = gl.getShaderParameter(o_shader, gl.COMPILE_STATUS);
                if (b_ok) {
                    window.monaco.editor.setModelMarkers(o_model, 'owner', []);
                    window.monaco.editor.setModelMarkers(o_model, 'shadertoy', []);
                } else {
                    var s_log = gl.getShaderInfoLog(o_shader);
                    if (s_log) {
                        this.handleErrors(null, true, s_log, false, o_editor, n_header_lines);
                    }
                }
            } catch (ignore) {
            } finally {
                if (o_shader && gl) {
                    try {
                        gl.deleteShader(o_shader);
                    } catch (ignoreDel) {}
                }
            }
        },

        setCompilationErrorsHandler: function(editor) {
            var self = this;
            var defaultHandler = window.ShaderToy.prototype.SetErrors;

            window.ShaderToy.prototype.SetErrors = function(isError, errorStr, fromScript) {
                var o_result = defaultHandler.apply(this, arguments);

                var o_target_editor = editor || self.o_editor_monaco;
                if (isError) {
                    self.handleErrors(this.mErrors, isError, errorStr, fromScript, o_target_editor);
                } else if (o_target_editor && o_target_editor.getModel) {
                    self.b_live_validation_throttled = false;
                    window.monaco.editor.setModelMarkers(o_target_editor.getModel(), 'owner', []);
                    window.monaco.editor.setModelMarkers(o_target_editor.getModel(), 'shadertoy', []);
                }

                return o_result;
            };
        },

        setupInlineWidgets: function(o_editor) {
            if (
                !o_editor ||
                !window.monaco ||
                !window.monaco.Range ||
                !window.monaco.editor ||
                !window.monaco.editor.ContentWidgetPositionPreference ||
                !window.monaco.editor.PositionAffinity ||
                typeof o_editor.deltaDecorations !== 'function' ||
                typeof o_editor.addContentWidget !== 'function'
            ) {
                return null;
            }

            var self = this;
            var MAX_INLINE_WIDGETS = 200;
            var INLINE_WIDGET_RE = /(\/\*color(?:\s+transform\s*=\s*(none|gamma|srgb))?\s*\*\/\s*)vec3\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)|(\/\*slider(?:\s+min\s*=\s*(-?(?:\d+(?:\.\d+)?|\.\d+))\s+max\s*=\s*(-?(?:\d+(?:\.\d+)?|\.\d+)))?\s*\*\/\s*)(-?(?:\d+(?:\.\d+)?|\.\d+))|(\/\*checkbox\s*\*\/\s*)(true|false)/g;
            var COMMENT_RE = {
                float: /\/\*slider(?:\s+min\s*=\s*-?(?:\d+(?:\.\d+)?|\.\d+)\s+max\s*=\s*-?(?:\d+(?:\.\d+)?|\.\d+))?\s*\*\/\s*$/,
                vec3: /\/\*color(?:\s+transform\s*=\s*(?:none|gamma|srgb))?\s*\*\/\s*$/,
                bool: /\/\*checkbox\s*\*\/\s*$/
            };
            var VALUE_RE = {
                float: /^-?(?:\d+(?:\.\d+)?|\.\d+)/,
                vec3: /^vec3\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/,
                bool: /^(?:true|false)/
            };
            var CONST_PREFIX_RE = /\bconst\s+(?:float|vec3|bool)\s+\w+\s*=\s*(?:\/\*[^*]*\*\/\s*)?$/;

            var clamp01 = function(n_val) {
                return Math.max(0, Math.min(1, n_val));
            };

            var normalizeTransform = function(s_transform) {
                return s_transform === 'gamma' || s_transform === 'srgb' ? s_transform : 'none';
            };

            var linearToSrgbChannel = function(n_c) {
                return n_c < 0.0031308 ? n_c * 12.92 : 1.055 * Math.pow(n_c, 1 / 2.4) - 0.055;
            };

            var srgbToLinearChannel = function(n_c) {
                return n_c <= 0.04045 ? n_c / 12.92 : Math.pow((n_c + 0.055) / 1.055, 2.4);
            };

            var codeToDisplayRgb = function(a_rgb, s_transform) {
                var s_mode = normalizeTransform(s_transform);
                if (s_mode === 'gamma') {
                    return [
                        clamp01(Math.pow(a_rgb[0], 1 / 2.2)),
                        clamp01(Math.pow(a_rgb[1], 1 / 2.2)),
                        clamp01(Math.pow(a_rgb[2], 1 / 2.2))
                    ];
                }
                if (s_mode === 'srgb') {
                    return [
                        clamp01(linearToSrgbChannel(a_rgb[0])),
                        clamp01(linearToSrgbChannel(a_rgb[1])),
                        clamp01(linearToSrgbChannel(a_rgb[2]))
                    ];
                }
                return [clamp01(a_rgb[0]), clamp01(a_rgb[1]), clamp01(a_rgb[2])];
            };

            var displayToCodeRgb = function(a_rgb, s_transform) {
                var s_mode = normalizeTransform(s_transform);
                if (s_mode === 'gamma') {
                    return [
                        Math.pow(a_rgb[0], 2.2),
                        Math.pow(a_rgb[1], 2.2),
                        Math.pow(a_rgb[2], 2.2)
                    ];
                }
                if (s_mode === 'srgb') {
                    return [
                        srgbToLinearChannel(a_rgb[0]),
                        srgbToLinearChannel(a_rgb[1]),
                        srgbToLinearChannel(a_rgb[2])
                    ];
                }
                return [a_rgb[0], a_rgb[1], a_rgb[2]];
            };

            var channelToHex = function(n_val) {
                return Math.max(0, Math.min(255, Math.round(parseFloat(n_val) * 255))).toString(16).padStart(2, '0');
            };

            var rgbToHex = function(a_rgb) {
                return '#' + channelToHex(a_rgb[0]) + channelToHex(a_rgb[1]) + channelToHex(a_rgb[2]);
            };

            var hexToRgb = function(s_hex) {
                return [
                    parseInt(s_hex.slice(1, 3), 16) / 255,
                    parseInt(s_hex.slice(3, 5), 16) / 255,
                    parseInt(s_hex.slice(5, 7), 16) / 255
                ];
            };

            var rgbToHsv = function(n_r, n_g, n_b) {
                var n_max = Math.max(n_r, n_g, n_b);
                var n_min = Math.min(n_r, n_g, n_b);
                var n_d = n_max - n_min;
                var n_h = 0;
                if (n_d !== 0) {
                    if (n_max === n_r) {
                        n_h = ((n_g - n_b) / n_d + (n_g < n_b ? 6 : 0)) / 6;
                    } else if (n_max === n_g) {
                        n_h = ((n_b - n_r) / n_d + 2) / 6;
                    } else {
                        n_h = ((n_r - n_g) / n_d + 4) / 6;
                    }
                }
                return [n_h, n_max === 0 ? 0 : n_d / n_max, n_max];
            };

            var hsvToRgb = function(n_h, n_s, n_v) {
                var n_i = Math.floor(n_h * 6);
                var n_f = n_h * 6 - n_i;
                var n_p = n_v * (1 - n_s);
                var n_q = n_v * (1 - n_f * n_s);
                var n_t = n_v * (1 - (1 - n_f) * n_s);
                switch (n_i % 6) {
                    case 0:
                        return [n_v, n_t, n_p];
                    case 1:
                        return [n_q, n_v, n_p];
                    case 2:
                        return [n_p, n_v, n_t];
                    case 3:
                        return [n_p, n_q, n_v];
                    case 4:
                        return [n_t, n_p, n_v];
                    default:
                        return [n_v, n_p, n_q];
                }
            };

            var formatVec3 = function(a_rgb) {
                return 'vec3(' + a_rgb[0].toFixed(3) + ', ' + a_rgb[1].toFixed(3) + ', ' + a_rgb[2].toFixed(3) + ')';
            };

            var formatColorComment = function(s_transform, s_existing_comment) {
                var o_ws_match = s_existing_comment ? s_existing_comment.match(/\*\/(\s*)$/) : null;
                var s_ws = o_ws_match ? o_ws_match[1] : '';
                if (s_transform === 'gamma' || s_transform === 'srgb') {
                    return '/*color transform=' + s_transform + '*/' + s_ws;
                }
                return '/*color*/' + s_ws;
            };

            var computeColorHex = function(s_r, s_g, s_b, s_transform) {
                var a_raw = [clamp01(parseFloat(s_r)), clamp01(parseFloat(s_g)), clamp01(parseFloat(s_b))];
                return rgbToHex(codeToDisplayRgb(a_raw, s_transform));
            };

            var formatSliderFloat = function(rawVal) {
                var s_val = Number(rawVal).toFixed(6).replace(/\.?0+$/, '');
                if (s_val === '-0' || s_val === '') {
                    s_val = '0';
                }
                if (s_val.indexOf('.') < 0) {
                    s_val += '.0';
                }
                return s_val;
            };

            var readVec3At = function(o_model, n_offset) {
                if (!o_model || o_model.isDisposed()) {
                    return null;
                }
                var s_doc = o_model.getValue();
                var s_slice = s_doc.slice(n_offset, n_offset + 64);
                var o_match = s_slice.match(VALUE_RE.vec3);
                if (!o_match) {
                    return null;
                }
                return {
                    text: o_match[0],
                    rgb: [
                        clamp01(parseFloat(o_match[1])),
                        clamp01(parseFloat(o_match[2])),
                        clamp01(parseFloat(o_match[3]))
                    ]
                };
            };

            var readColorCommentBefore = function(o_model, n_offset) {
                if (!o_model || o_model.isDisposed()) {
                    return null;
                }
                var s_doc = o_model.getValue();
                var n_start = Math.max(0, n_offset - 80);
                var o_match = s_doc.slice(n_start, n_offset).match(COMMENT_RE.vec3);
                if (!o_match) {
                    return null;
                }
                return {
                    from: n_offset - o_match[0].length,
                    to: n_offset,
                    text: o_match[0],
                    transform: normalizeTransform(o_match[1])
                };
            };

            var readSliderAt = function(o_model, n_offset) {
                if (!o_model || o_model.isDisposed()) {
                    return null;
                }
                var s_slice = o_model.getValue().slice(n_offset, n_offset + 64);
                var o_match = s_slice.match(VALUE_RE.float);
                return o_match ? { pos: n_offset, text: o_match[0] } : null;
            };

            var readCheckboxAt = function(o_model, n_offset) {
                if (!o_model || o_model.isDisposed()) {
                    return null;
                }
                var s_slice = o_model.getValue().slice(n_offset, n_offset + 5);
                var o_match = s_slice.match(VALUE_RE.bool);
                return o_match ? { pos: n_offset, text: o_match[0] } : null;
            };

            var o_active_picker = null;
            var closeColorPicker = function() {
                if (o_active_picker !== null) {
                    var o_picker = o_active_picker;
                    o_active_picker = null;
                    o_picker.destroy();
                }
            };

            var a_live_entries = [];
            var n_live_counter = 0;
            var b_in_gesture = false;
            var b_committing = false;
            var n_fallback_compile_timer = null;

            var canUseLiveUniform = function() {
                var st = window.gShaderToy;
                if (!st || !st.mEffect) {
                    return false;
                }
                if (
                    typeof st.mEffect.BeginLiveUniform !== 'function' ||
                    typeof st.mEffect.UpdateLiveUniform !== 'function'
                ) {
                    return false;
                }
                if (typeof st.mState === 'number' && st.mState !== 1) {
                    return false;
                }
                if (st.mCapture && typeof st.mCapture.isBusy === 'function' && st.mCapture.isBusy()) {
                    return false;
                }
                return true;
            };

            var scheduleFallbackCompile = function() {
                clearTimeout(n_fallback_compile_timer);
                n_fallback_compile_timer = setTimeout(function() {
                    if (self.isMonacoSelected()) {
                        self.compileShader();
                    }
                }, 150);
            };

            var rewriteWithLiveUniforms = function(s_source, a_entries) {
                var a_replacements = [];
                for (var i = 0; i < a_entries.length; i++) {
                    var o_entry = a_entries[i];
                    a_replacements.push({ from: o_entry.from, to: o_entry.to, text: o_entry.name });
                    var o_const_match = s_source.slice(0, o_entry.from).match(CONST_PREFIX_RE);
                    if (o_const_match) {
                        var n_const_start = o_entry.from - o_const_match[0].length;
                        var o_kw_match = o_const_match[0].match(/^const\s+/);
                        if (o_kw_match) {
                            a_replacements.push({
                                from: n_const_start,
                                to: n_const_start + o_kw_match[0].length,
                                text: ''
                            });
                        }
                    }
                }
                a_replacements.sort(function(a, b) {
                    return b.from - a.from;
                });
                var s_out = s_source;
                for (var j = 0; j < a_replacements.length; j++) {
                    var o_rep = a_replacements[j];
                    s_out = s_out.slice(0, o_rep.from) + o_rep.text + s_out.slice(o_rep.to);
                }
                return s_out;
            };

            var isValidEntry = function(s_doc, o_entry) {
                if (o_entry.from < 0 || o_entry.to > s_doc.length || o_entry.from >= o_entry.to) {
                    return false;
                }
                var s_before = s_doc.slice(Math.max(0, o_entry.from - 80), o_entry.from);
                var s_after = s_doc.slice(o_entry.from, o_entry.from + 64);
                return COMMENT_RE[o_entry.type].test(s_before) && VALUE_RE[o_entry.type].test(s_after);
            };

            var readEntryValue = function(s_doc, o_entry) {
                var o_match = s_doc.slice(o_entry.from, o_entry.from + 64).match(VALUE_RE[o_entry.type]);
                if (!o_match) {
                    return null;
                }
                if (o_entry.type === 'vec3') {
                    return [parseFloat(o_match[1]), parseFloat(o_match[2]), parseFloat(o_match[3])];
                }
                if (o_entry.type === 'bool') {
                    return [o_match[0] === 'true'];
                }
                return [parseFloat(o_match[0])];
            };

            var reportLiveUniformErrors = function() {
                var st = window.gShaderToy;
                if (!st || !st.mEffect) {
                    return;
                }
                if (
                    typeof st.SetErrors === 'function' &&
                    typeof st.mEffect.GetError === 'function' &&
                    typeof st.mEffect.GetErrorStr === 'function'
                ) {
                    st.SetErrors(st.mEffect.GetError(st.mActiveDoc), st.mEffect.GetErrorStr(st.mActiveDoc), false);
                }
                if (typeof st.SetErrorsGlobal === 'function' && typeof st.mEffect.GetErrorGlobal === 'function') {
                    st.SetErrorsGlobal(st.mEffect.GetErrorGlobal());
                }
            };

            var finalizeLiveUniforms = function(n_pass_id, a_names, s_code, b_close_picker) {
                if (b_close_picker) {
                    closeColorPicker();
                }
                var st = window.gShaderToy;
                if (st && st.mPass && st.mPass[n_pass_id]) {
                    st.mPass[n_pass_id].mDirty = false;
                    if (typeof window.minify === 'function') {
                        st.mPass[n_pass_id].mCharCount = window.minify(s_code).length;
                        st.mPass[n_pass_id].mCharCountDirty = false;
                    }
                }
                if (st && st.mEffect && typeof st.mEffect.EndLiveUniform === 'function') {
                    st.mEffect.EndLiveUniform(n_pass_id, a_names, s_code, reportLiveUniformErrors);
                }
            };

            var rangeFromOffsets = function(o_model, n_from, n_to) {
                var o_start = o_model.getPositionAt(n_from);
                var o_end = o_model.getPositionAt(n_to);
                return new window.monaco.Range(o_start.lineNumber, o_start.column, o_end.lineNumber, o_end.column);
            };

            var mapOffsetThroughChange = function(n_offset, n_change_from, n_change_to, n_delta, n_bias) {
                if (n_change_to < n_offset) {
                    return n_offset + n_delta;
                }
                if (n_change_to === n_offset) {
                    if (n_change_from === n_change_to) {
                        return n_bias >= 0 ? n_offset + n_delta : n_offset;
                    }
                    return n_offset + n_delta;
                }
                if (n_change_from < n_offset) {
                    return n_change_from + (n_bias >= 0 ? (n_change_to - n_change_from) + n_delta : 0);
                }
                return n_offset;
            };

            var o_live_edit = {
                isActive: function() {
                    return a_live_entries.length > 0;
                },
                inGesture: function() {
                    return b_in_gesture;
                },
                beginGesture: function() {
                    b_in_gesture = true;
                },
                endGesture: function() {
                    b_in_gesture = false;
                },
                preview: function(o_model, a_edits) {
                    if (!o_model || o_model.isDisposed()) {
                        return;
                    }
                    var a_list = Array.isArray(a_edits) ? a_edits : [a_edits];
                    var a_monaco_edits = [];
                    for (var i = 0; i < a_list.length; i++) {
                        var o_ed = a_list[i];
                        a_monaco_edits.push({
                            range: rangeFromOffsets(o_model, o_ed.from, o_ed.to),
                            text: o_ed.insert
                        });
                    }
                    o_model.applyEdits(a_monaco_edits, false);
                },
                commit: function(o_model, n_from, n_to, s_baseline, s_final) {
                    if (!o_model || o_model.isDisposed()) {
                        return;
                    }
                    if (s_baseline !== s_final) {
                        b_committing = true;
                        try {
                            o_model.applyEdits([
                                {
                                    range: rangeFromOffsets(o_model, n_from, n_to),
                                    text: s_baseline
                                }
                            ], false);
                            var a_selections = o_editor.getSelections() || [];
                            o_model.pushStackElement();
                            o_model.pushEditOperations(
                                a_selections,
                                [
                                    {
                                        range: rangeFromOffsets(o_model, n_from, n_from + s_baseline.length),
                                        text: s_final,
                                        forceMoveMarkers: true
                                    }
                                ],
                                function() {
                                    return a_selections;
                                }
                            );
                            o_model.pushStackElement();
                        } finally {
                            b_committing = false;
                        }
                    }
                    if (!canUseLiveUniform() && s_baseline !== s_final) {
                        scheduleFallbackCompile();
                    }
                },
                applySingleUndoEdit: function(o_model, n_from, n_to, s_insert) {
                    if (!o_model || o_model.isDisposed()) {
                        return;
                    }
                    var a_selections = o_editor.getSelections() || [];
                    o_model.pushStackElement();
                    o_model.pushEditOperations(
                        a_selections,
                        [
                            {
                                range: rangeFromOffsets(o_model, n_from, n_to),
                                text: s_insert,
                                forceMoveMarkers: true
                            }
                        ],
                        function() {
                            return a_selections;
                        }
                    );
                    o_model.pushStackElement();
                },
                touch: function(n_from, n_to, s_type, a_value) {
                    if (!canUseLiveUniform()) {
                        scheduleFallbackCompile();
                        return;
                    }
                    var st = window.gShaderToy;
                    var n_active_pass = typeof st.mActiveDoc === 'number' ? st.mActiveDoc : 0;
                    for (var i = 0; i < a_live_entries.length; i++) {
                        var o_existing = a_live_entries[i];
                        if (
                            o_existing.passId === n_active_pass &&
                            o_existing.type === s_type &&
                            n_from < o_existing.to &&
                            n_to > o_existing.from
                        ) {
                            o_existing.from = n_from;
                            o_existing.to = n_to;
                            st.mEffect.UpdateLiveUniform(o_existing.passId, o_existing.name, a_value);
                            return;
                        }
                    }
                    var o_model = o_editor.getModel();
                    if (!o_model || o_model.isDisposed()) {
                        return;
                    }
                    var o_entry = {
                        passId: n_active_pass,
                        name: 'uLiveValueM' + n_live_counter,
                        type: s_type,
                        from: n_from,
                        to: n_to
                    };
                    n_live_counter++;
                    a_live_entries.push(o_entry);
                    var s_rewritten = rewriteWithLiveUniforms(o_model.getValue(), a_live_entries);
                    st.mEffect.BeginLiveUniform(o_entry.passId, o_entry.name, s_type, a_value, s_rewritten, null);
                },
                sync: function(o_event, o_model) {
                    if (a_live_entries.length === 0 || b_committing || !o_model || o_model.isDisposed()) {
                        return;
                    }
                    var a_changes = o_event && Array.isArray(o_event.changes) ? o_event.changes : [];
                    for (var c = 0; c < a_changes.length; c++) {
                        var o_ch = a_changes[c];
                        var n_cfrom = o_ch.rangeOffset;
                        var n_cto = n_cfrom + o_ch.rangeLength;
                        var n_delta = o_ch.text.length - o_ch.rangeLength;
                        for (var e = 0; e < a_live_entries.length; e++) {
                            a_live_entries[e].from = mapOffsetThroughChange(a_live_entries[e].from, n_cfrom, n_cto, n_delta, 1);
                            a_live_entries[e].to = mapOffsetThroughChange(a_live_entries[e].to, n_cfrom, n_cto, n_delta, -1);
                        }
                    }
                    var n_pass_id = a_live_entries[0].passId;
                    var s_doc = o_model.getValue();
                    var a_invalid = [];
                    var a_valid = [];
                    for (var i = 0; i < a_live_entries.length; i++) {
                        var o_item = a_live_entries[i];
                        if (isValidEntry(s_doc, o_item)) {
                            var o_val_match = s_doc.slice(o_item.from, o_item.from + 64).match(VALUE_RE[o_item.type]);
                            if (o_val_match) {
                                o_item.to = o_item.from + o_val_match[0].length;
                            }
                            a_valid.push(o_item);
                        } else {
                            a_invalid.push(o_item);
                        }
                    }
                    a_live_entries = a_valid;
                    if (a_invalid.length > 0) {
                        var a_invalid_names = a_invalid.map(function(v) {
                            return v.name;
                        });
                        var b_has_vec3 = a_invalid.some(function(v) {
                            return v.type === 'vec3';
                        });
                        if (a_valid.length === 0) {
                            finalizeLiveUniforms(n_pass_id, a_invalid_names, s_doc, b_has_vec3);
                        } else {
                            if (b_has_vec3) {
                                closeColorPicker();
                            }
                            if (window.gShaderToy && window.gShaderToy.mEffect && typeof window.gShaderToy.mEffect.EndLiveUniform === 'function') {
                                window.gShaderToy.mEffect.EndLiveUniform(
                                    n_pass_id,
                                    a_invalid_names,
                                    rewriteWithLiveUniforms(s_doc, a_valid),
                                    reportLiveUniformErrors
                                );
                            }
                        }
                    }
                    if (window.gShaderToy && window.gShaderToy.mEffect && typeof window.gShaderToy.mEffect.UpdateLiveUniform === 'function') {
                        for (var k = 0; k < a_live_entries.length; k++) {
                            var o_parsed = readEntryValue(s_doc, a_live_entries[k]);
                            if (o_parsed !== null) {
                                window.gShaderToy.mEffect.UpdateLiveUniform(
                                    a_live_entries[k].passId,
                                    a_live_entries[k].name,
                                    o_parsed
                                );
                            }
                        }
                    }
                },
                end: function() {
                    closeColorPicker();
                    if (a_live_entries.length === 0) {
                        return;
                    }
                    var n_pass_id = a_live_entries[0].passId;
                    var a_names = a_live_entries.map(function(v) {
                        return v.name;
                    });
                    a_live_entries = [];
                    var s_code = self.getPassDocText(n_pass_id);
                    finalizeLiveUniforms(n_pass_id, a_names, s_code, false);
                },
                cancel: function() {
                    closeColorPicker();
                    if (a_live_entries.length === 0) {
                        return;
                    }
                    var n_pass_id = a_live_entries[0].passId;
                    var a_names = a_live_entries.map(function(v) {
                        return v.name;
                    });
                    a_live_entries = [];
                    if (window.gShaderToy && window.gShaderToy.mEffect && typeof window.gShaderToy.mEffect.CancelLiveUniform === 'function') {
                        window.gShaderToy.mEffect.CancelLiveUniform(n_pass_id, a_names);
                    }
                }
            };

            var openColorPicker = function(o_rec) {
                closeColorPicker();
                var o_model = o_editor.getModel();
                if (!o_model || o_model.isDisposed()) {
                    return;
                }
                o_live_edit.beginGesture();

                var o_swatch = o_rec.controlEl;
                var s_transform = normalizeTransform(o_swatch.dataset.transform);
                var o_state = {
                    h: 0,
                    s: 1,
                    v: 1,
                    format: 0,
                    applyMode: s_transform,
                    dragging: false
                };
                var a_formats = ['rgb', 'hex'];

                var n_init_offset = o_rec.getOffset();
                var o_init_vec3 = readVec3At(o_model, n_init_offset);
                var o_init_comment = readColorCommentBefore(o_model, n_init_offset);
                var s_baseline = (o_init_comment ? o_init_comment.text : '') + (o_init_vec3 ? o_init_vec3.text : '');
                var a_init_code_rgb = o_init_vec3 ? o_init_vec3.rgb : hexToRgb(o_swatch.dataset.hex || '#ff0000');
                var a_init_display_rgb = codeToDisplayRgb(a_init_code_rgb, s_transform);
                var s_init_hex = rgbToHex(a_init_display_rgb);

                o_swatch.dataset.hex = s_init_hex;
                o_swatch.style.backgroundColor = s_init_hex;

                var a_init_hsv = rgbToHsv(a_init_display_rgb[0], a_init_display_rgb[1], a_init_display_rgb[2]);
                o_state.h = a_init_hsv[0];
                o_state.s = a_init_hsv[1];
                o_state.v = a_init_hsv[2];
                var o_initial_hsv = { h: a_init_hsv[0], s: a_init_hsv[1], v: a_init_hsv[2] };

                var s_assume_label = (window.gText && window.gText.WATCH_COLOR_ASSUME) || 'Transform';
                var s_none_label = (window.gText && window.gText.WATCH_COLOR_NONE) || 'None';

                var o_popup = document.createElement('div');
                o_popup.className = 'ste-color-picker';
                o_popup.innerHTML = [
                    '<div class="ste-color-picker-sv">',
                    '    <div class="ste-color-picker-sv-white"></div>',
                    '    <div class="ste-color-picker-sv-black"></div>',
                    '    <div class="ste-color-picker-sv-cursor"></div>',
                    '</div>',
                    '<div class="ste-color-picker-bar">',
                    '    <button type="button" class="ste-color-picker-eyedrop" title="Eyedropper">',
                    '        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M20.71 5.63l-2.34-2.34a1 1 0 0 0-1.41 0l-3.12 3.12-1.33-1.34 1.42-1.41-1.42-1.41-7.07 7.07 1.41 1.41 1.42-1.41 1.34 1.34-7.79 7.78a1.5 1.5 0 0 0 2.12 2.12l7.78-7.78 3.54 3.54 1.41-1.41-3.54-3.54 3.12-3.12a1 1 0 0 0 0-1.42z"/></svg>',
                    '    </button>',
                    '    <button type="button" class="ste-color-picker-reset" title="Reset">',
                    '        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z"/></svg>',
                    '    </button>',
                    '    <div class="ste-color-picker-preview"></div>',
                    '    <div class="ste-color-picker-hue">',
                    '        <div class="ste-color-picker-hue-track"></div>',
                    '        <div class="ste-color-picker-hue-thumb"></div>',
                    '    </div>',
                    '</div>',
                    '<div class="ste-color-picker-values">',
                    '    <div class="ste-color-picker-fields"></div>',
                    '    <select class="ste-color-picker-format">',
                    '        <option value="0">RGB</option>',
                    '        <option value="1">Hex</option>',
                    '    </select>',
                    '</div>',
                    '<div class="ste-color-picker-apply">',
                    '    <label class="ste-color-picker-apply-label">',
                    '        <span></span>',
                    '        <select class="ste-color-picker-apply-mode">',
                    '            <option value="none"></option>',
                    '            <option value="gamma">inv-Gamma</option>',
                    '            <option value="srgb">inv-sRGB</option>',
                    '        </select>',
                    '    </label>',
                    '</div>'
                ].join('');

                var o_assume_span = o_popup.querySelector('.ste-color-picker-apply-label span');
                var o_none_opt = o_popup.querySelector('.ste-color-picker-apply-mode option[value="none"]');
                if (o_assume_span) {
                    o_assume_span.textContent = s_assume_label;
                }
                if (o_none_opt) {
                    o_none_opt.textContent = s_none_label;
                }

                var o_sv = o_popup.querySelector('.ste-color-picker-sv');
                var o_sv_cursor = o_popup.querySelector('.ste-color-picker-sv-cursor');
                var o_preview = o_popup.querySelector('.ste-color-picker-preview');
                var o_hue = o_popup.querySelector('.ste-color-picker-hue');
                var o_hue_thumb = o_popup.querySelector('.ste-color-picker-hue-thumb');
                var o_fields = o_popup.querySelector('.ste-color-picker-fields');
                var o_eyedrop = o_popup.querySelector('.ste-color-picker-eyedrop');
                var o_format_sel = o_popup.querySelector('.ste-color-picker-format');
                var o_reset_btn = o_popup.querySelector('.ste-color-picker-reset');
                var o_mode_sel = o_popup.querySelector('.ste-color-picker-apply-mode');

                if (!window.EyeDropper) {
                    o_eyedrop.hidden = true;
                }

                var currentDisplayRgb = function() {
                    return hsvToRgb(o_state.h, o_state.s, o_state.v);
                };

                var updateVisuals = function() {
                    var s_hue_hex = rgbToHex(hsvToRgb(o_state.h, 1, 1));
                    o_sv.style.backgroundColor = s_hue_hex;
                    o_sv_cursor.style.left = o_state.s * 100 + '%';
                    o_sv_cursor.style.top = (1 - o_state.v) * 100 + '%';
                    o_hue_thumb.style.left = o_state.h * 100 + '%';
                    o_hue_thumb.style.backgroundColor = s_hue_hex;
                    o_preview.style.background = 'linear-gradient(to right, ' + s_init_hex + ' 50%, ' + rgbToHex(currentDisplayRgb()) + ' 50%)';
                };

                var applyColorChange = function() {
                    var a_display_rgb = currentDisplayRgb();
                    var a_code_rgb = displayToCodeRgb(a_display_rgb, o_state.applyMode);
                    var s_hex = rgbToHex(a_display_rgb);
                    var s_mode = normalizeTransform(o_state.applyMode);

                    o_swatch.dataset.hex = s_hex;
                    o_swatch.dataset.transform = s_mode;
                    o_swatch.style.backgroundColor = s_hex;
                    o_preview.style.background = 'linear-gradient(to right, ' + s_init_hex + ' 50%, ' + s_hex + ' 50%)';
                    o_hue_thumb.style.backgroundColor = rgbToHex(hsvToRgb(o_state.h, 1, 1));

                    var o_cur_model = o_editor.getModel();
                    if (!o_cur_model || o_cur_model.isDisposed()) {
                        return;
                    }
                    var n_offset = o_rec.getOffset();
                    var o_vec3 = readVec3At(o_cur_model, n_offset);
                    if (!o_vec3) {
                        return;
                    }
                    var s_new_vec3 = formatVec3(a_code_rgb);
                    var o_comment = readColorCommentBefore(o_cur_model, n_offset);
                    var s_new_comment = o_comment ? formatColorComment(s_mode, o_comment.text) : null;

                    o_live_edit.touch(n_offset, n_offset + o_vec3.text.length, 'vec3', a_code_rgb);

                    var a_edits = [];
                    if (o_comment && s_new_comment !== null && o_comment.text !== s_new_comment) {
                        a_edits.push({ from: o_comment.from, to: o_comment.to, insert: s_new_comment });
                    }
                    if (o_vec3.text !== s_new_vec3) {
                        a_edits.push({ from: n_offset, to: n_offset + o_vec3.text.length, insert: s_new_vec3 });
                    }
                    if (a_edits.length > 0) {
                        o_live_edit.preview(o_cur_model, a_edits);
                    }
                };

                var renderFields = function() {
                    o_fields.textContent = '';
                    var a_rgb = currentDisplayRgb();
                    var s_fmt = a_formats[o_state.format];

                    var createField = function(s_label, s_val, f_on_commit) {
                        var o_label = document.createElement('label');
                        o_label.className = 'ste-color-picker-field';
                        var o_tag = document.createElement('span');
                        o_tag.className = 'ste-color-picker-field-tag';
                        o_tag.textContent = s_label;
                        var o_input = document.createElement('input');
                        o_input.type = 'text';
                        o_input.value = s_val;
                        o_input.spellcheck = false;
                        o_label.appendChild(o_tag);
                        o_label.appendChild(o_input);
                        o_fields.appendChild(o_label);
                        o_input.addEventListener('focus', function() {
                            o_input.select();
                        });
                        o_input.addEventListener('keydown', function(e) {
                            if (e.key === 'Enter') {
                                f_on_commit(o_input.value);
                                o_input.blur();
                            }
                        });
                        o_input.addEventListener('change', function() {
                            f_on_commit(o_input.value);
                        });
                    };

                    if (s_fmt === 'rgb') {
                        var a_labels = ['R', 'G', 'B'];
                        a_labels.forEach(function(s_lbl, n_idx) {
                            createField(s_lbl, String(Math.round(a_rgb[n_idx] * 255)), function(s_raw) {
                                var n_parsed = parseInt(s_raw, 10);
                                var n_byte = Math.max(0, Math.min(255, isNaN(n_parsed) ? 0 : n_parsed));
                                var a_next = currentDisplayRgb();
                                a_next[n_idx] = n_byte / 255;
                                var a_hsv = rgbToHsv(a_next[0], a_next[1], a_next[2]);
                                o_state.h = a_hsv[0];
                                o_state.s = a_hsv[1];
                                o_state.v = a_hsv[2];
                                updateVisuals();
                                renderFields();
                                applyColorChange();
                            });
                        });
                    } else {
                        createField('Hex', rgbToHex(a_rgb).slice(1).toUpperCase(), function(s_raw) {
                            var s_clean = s_raw.trim().replace(/^#/, '');
                            if (/^[0-9a-fA-F]{3}$/.test(s_clean)) {
                                s_clean = s_clean[0] + s_clean[0] + s_clean[1] + s_clean[1] + s_clean[2] + s_clean[2];
                            }
                            if (!/^[0-9a-fA-F]{6}$/.test(s_clean)) {
                                renderFields();
                                return;
                            }
                            var a_next = hexToRgb('#' + s_clean);
                            var a_hsv = rgbToHsv(a_next[0], a_next[1], a_next[2]);
                            o_state.h = a_hsv[0];
                            o_state.s = a_hsv[1];
                            o_state.v = a_hsv[2];
                            updateVisuals();
                            renderFields();
                            applyColorChange();
                        });
                    }
                };

                var updateFromPointer = function(o_target, n_client_x, n_client_y, s_kind) {
                    var o_rect = o_target.getBoundingClientRect();
                    var n_fx = Math.max(0, Math.min(1, (n_client_x - o_rect.left) / Math.max(o_rect.width, 1)));
                    var n_fy = Math.max(0, Math.min(1, (n_client_y - o_rect.top) / Math.max(o_rect.height, 1)));
                    if (s_kind === 'sv') {
                        o_state.s = n_fx;
                        o_state.v = 1 - n_fy;
                    } else {
                        o_state.h = n_fx;
                    }
                    updateVisuals();
                    applyColorChange();
                };

                var bindDragSurface = function(o_surface, s_kind) {
                    o_surface.addEventListener('pointerdown', function(e) {
                        if (e.button !== 0) {
                            return;
                        }
                        e.preventDefault();
                        o_state.dragging = true;
                        if (typeof o_surface.setPointerCapture === 'function') {
                            try {
                                o_surface.setPointerCapture(e.pointerId);
                            } catch (ignoreCapture) {}
                        }
                        updateFromPointer(o_surface, e.clientX, e.clientY, s_kind);
                    });
                    o_surface.addEventListener('pointermove', function(e) {
                        if (o_state.dragging) {
                            updateFromPointer(o_surface, e.clientX, e.clientY, s_kind);
                        }
                    });
                    o_surface.addEventListener('pointerup', function(e) {
                        if (o_state.dragging) {
                            o_state.dragging = false;
                            if (typeof o_surface.releasePointerCapture === 'function') {
                                try {
                                    o_surface.releasePointerCapture(e.pointerId);
                                } catch (ignoreRelease) {}
                            }
                            renderFields();
                            applyColorChange();
                        }
                    });
                    o_surface.addEventListener('pointercancel', function() {
                        if (o_state.dragging) {
                            o_state.dragging = false;
                            renderFields();
                            applyColorChange();
                        }
                    });
                };

                bindDragSurface(o_sv, 'sv');
                bindDragSurface(o_hue, 'hue');

                o_format_sel.value = String(o_state.format);
                o_format_sel.addEventListener('change', function() {
                    o_state.format = parseInt(o_format_sel.value, 10) || 0;
                    renderFields();
                });

                o_mode_sel.value = o_state.applyMode;
                o_mode_sel.addEventListener('change', function() {
                    o_state.applyMode = o_mode_sel.value;
                    applyColorChange();
                });

                o_eyedrop.addEventListener('click', function(e) {
                    e.preventDefault();
                    if (!window.EyeDropper) {
                        return;
                    }
                    new window.EyeDropper().open().then(function(o_res) {
                        var a_rgb = hexToRgb(o_res.sRGBHex.toLowerCase());
                        var a_hsv = rgbToHsv(a_rgb[0], a_rgb[1], a_rgb[2]);
                        o_state.h = a_hsv[0];
                        o_state.s = a_hsv[1];
                        o_state.v = a_hsv[2];
                        updateVisuals();
                        renderFields();
                        applyColorChange();
                    }).catch(function() {});
                });

                o_reset_btn.addEventListener('click', function(e) {
                    e.preventDefault();
                    o_state.h = o_initial_hsv.h;
                    o_state.s = o_initial_hsv.s;
                    o_state.v = o_initial_hsv.v;
                    updateVisuals();
                    renderFields();
                    applyColorChange();
                });

                var positionPopup = function(b_close_if_offscreen) {
                    var o_rect = o_swatch.getBoundingClientRect();
                    if (o_rect.width === 0 && o_rect.height === 0) {
                        closeColorPicker();
                        return;
                    }
                    if (b_close_if_offscreen) {
                        var o_ed_dom = typeof o_editor.getDomNode === 'function' ? o_editor.getDomNode() : null;
                        if (o_ed_dom) {
                            var o_ed_rect = o_ed_dom.getBoundingClientRect();
                            if (o_rect.bottom < o_ed_rect.top || o_rect.top > o_ed_rect.bottom) {
                                closeColorPicker();
                                return;
                            }
                        }
                    }
                    var n_margin = 8;
                    var n_width = Math.min(320, window.innerWidth - n_margin * 2);
                    o_popup.style.width = n_width + 'px';
                    if (!o_popup.parentNode) {
                        document.body.appendChild(o_popup);
                    }
                    var n_height = o_popup.offsetHeight;
                    var n_left = o_rect.left;
                    var n_top = o_rect.bottom + 6;
                    if (n_left + n_width > window.innerWidth - n_margin) {
                        n_left = window.innerWidth - n_margin - n_width;
                    }
                    if (n_left < n_margin) {
                        n_left = n_margin;
                    }
                    if (n_top + n_height > window.innerHeight - n_margin) {
                        n_top = Math.max(n_margin, o_rect.top - n_height - 6);
                    }
                    o_popup.style.left = n_left + 'px';
                    o_popup.style.top = n_top + 'px';
                };

                var onOutsidePointerDown = function(e) {
                    if (!o_popup.contains(e.target) && e.target !== o_swatch) {
                        closeColorPicker();
                    }
                };
                var onKeyDownEscape = function(e) {
                    if (e.key === 'Escape') {
                        e.preventDefault();
                        closeColorPicker();
                    }
                };
                var onWindowResize = function() {
                    positionPopup(false);
                };

                var o_scroll_sub = typeof o_editor.onDidScrollChange === 'function'
                    ? o_editor.onDidScrollChange(function() {
                        positionPopup(true);
                    })
                    : null;
                var o_layout_sub = typeof o_editor.onDidLayoutChange === 'function'
                    ? o_editor.onDidLayoutChange(function() {
                        positionPopup(true);
                    })
                    : null;

                var o_picker_handle = {
                    swatch: o_swatch,
                    destroy: function() {
                        document.removeEventListener('pointerdown', onOutsidePointerDown, true);
                        document.removeEventListener('keydown', onKeyDownEscape, true);
                        window.removeEventListener('resize', onWindowResize, false);
                        if (o_scroll_sub && typeof o_scroll_sub.dispose === 'function') {
                            o_scroll_sub.dispose();
                        }
                        if (o_layout_sub && typeof o_layout_sub.dispose === 'function') {
                            o_layout_sub.dispose();
                        }
                        if (o_popup.parentNode) {
                            o_popup.parentNode.removeChild(o_popup);
                        }
                        o_swatch.classList.remove('ste-color-swatch-open');
                        o_swatch._colorPicker = null;
                        try {
                            var o_cur_model = o_editor.getModel();
                            var n_off = o_rec.getOffset();
                            var o_vec3 = readVec3At(o_cur_model, n_off);
                            if (o_vec3 && s_baseline) {
                                var o_comment = readColorCommentBefore(o_cur_model, n_off);
                                var n_start = o_comment ? o_comment.from : n_off;
                                var s_final = (o_comment ? o_comment.text : '') + o_vec3.text;
                                o_live_edit.commit(o_cur_model, n_start, n_off + o_vec3.text.length, s_baseline, s_final);
                            }
                        } catch (ignoreCommit) {}
                        o_live_edit.endGesture();
                    }
                };

                o_swatch.classList.add('ste-color-swatch-open');
                o_swatch._colorPicker = o_picker_handle;
                o_active_picker = o_picker_handle;
                updateVisuals();
                renderFields();
                positionPopup(false);

                document.addEventListener('pointerdown', onOutsidePointerDown, true);
                document.addEventListener('keydown', onKeyDownEscape, true);
                window.addEventListener('resize', onWindowResize, false);
            };

            var a_active_records = [];
            var a_decoration_ids = [];
            var n_widget_seq = 0;

            var getEditorLineHeight = function() {
                if (typeof o_editor.getOption === 'function' && window.monaco.editor.EditorOption) {
                    var n_lh = o_editor.getOption(window.monaco.editor.EditorOption.lineHeight);
                    if (typeof n_lh === 'number' && n_lh > 0) {
                        return n_lh;
                    }
                }
                return 19;
            };

            var createWidgetRecord = function(o_spec, o_model) {
                var s_id = 'ste-inline-widget-' + n_widget_seq;
                n_widget_seq++;

                var o_wrapper = document.createElement('div');
                o_wrapper.className = 'ste-monaco-inline-widget ste-monaco-inline-widget-' + o_spec.type;
                o_wrapper.style.height = getEditorLineHeight() + 'px';
                o_wrapper.addEventListener('mousedown', function(e) {
                    e.stopPropagation();
                }, false);

                var o_inner = document.createElement('span');
                o_inner.className = 'ste-monaco-inline-widget-inner';
                o_wrapper.appendChild(o_inner);

                var o_control = null;
                var o_rec = {
                    id: s_id,
                    type: o_spec.type,
                    min: o_spec.min,
                    max: o_spec.max,
                    hex: o_spec.hex,
                    transform: o_spec.transform,
                    checked: o_spec.checked,
                    position: o_spec.position,
                    decorationId: null,
                    domNode: o_wrapper,
                    controlEl: null,
                    contentWidget: null,
                    getOffset: function() {
                        var o_cur_model = o_editor.getModel();
                        if (!o_cur_model || o_cur_model.isDisposed()) {
                            return 0;
                        }
                        if (o_rec.decorationId && typeof o_cur_model.getDecorationRange === 'function') {
                            var o_range = o_cur_model.getDecorationRange(o_rec.decorationId);
                            if (o_range) {
                                return o_cur_model.getOffsetAt({
                                    lineNumber: o_range.startLineNumber,
                                    column: o_range.startColumn
                                });
                            }
                        }
                        return o_cur_model.getOffsetAt(o_rec.position);
                    }
                };

                if (o_spec.type === 'color') {
                    o_control = document.createElement('button');
                    o_control.type = 'button';
                    o_control.className = 'ste-color-swatch';
                    o_control.dataset.hex = o_spec.hex;
                    o_control.dataset.transform = o_spec.transform;
                    o_control.style.backgroundColor = o_spec.hex;
                    o_control.addEventListener('click', function(e) {
                        e.preventDefault();
                        e.stopPropagation();
                        if (o_control._colorPicker) {
                            closeColorPicker();
                        } else {
                            openColorPicker(o_rec);
                        }
                    });
                } else if (o_spec.type === 'slider') {
                    o_control = document.createElement('input');
                    o_control.type = 'range';
                    o_control.className = 'ste-inline-slider';
                    o_control.min = o_spec.min;
                    o_control.max = o_spec.max;
                    o_control.step = 'any';
                    o_control.value = o_spec.value;
                    o_control._sliderBaseline = null;

                    var commitSlider = function() {
                        if (o_control._sliderBaseline === null) {
                            return;
                        }
                        var o_cur_model = o_editor.getModel();
                        var o_cur = readSliderAt(o_cur_model, o_rec.getOffset());
                        if (o_cur) {
                            o_live_edit.commit(o_cur_model, o_cur.pos, o_cur.pos + o_cur.text.length, o_control._sliderBaseline, o_cur.text);
                        }
                        o_control._sliderBaseline = null;
                        o_live_edit.endGesture();
                    };

                    o_control.addEventListener('change', commitSlider);
                    o_control.addEventListener('blur', commitSlider);
                    o_control.addEventListener('input', function(e) {
                        var o_cur_model = o_editor.getModel();
                        var o_cur = readSliderAt(o_cur_model, o_rec.getOffset());
                        if (!o_cur) {
                            return;
                        }
                        if (o_control._sliderBaseline === null) {
                            o_control._sliderBaseline = o_cur.text;
                            o_live_edit.beginGesture();
                        }
                        var s_formatted = formatSliderFloat(e.target.value);
                        o_live_edit.touch(o_cur.pos, o_cur.pos + o_cur.text.length, 'float', [parseFloat(s_formatted)]);
                        if (o_cur.text !== s_formatted) {
                            o_live_edit.preview(o_cur_model, {
                                from: o_cur.pos,
                                to: o_cur.pos + o_cur.text.length,
                                insert: s_formatted
                            });
                        }
                    });
                } else {
                    o_control = document.createElement('input');
                    o_control.type = 'checkbox';
                    o_control.className = 'ste-inline-checkbox';
                    o_control.checked = o_spec.checked;
                    o_control.addEventListener('change', function(e) {
                        var o_cur_model = o_editor.getModel();
                        var o_cur = readCheckboxAt(o_cur_model, o_rec.getOffset());
                        if (!o_cur) {
                            return;
                        }
                        var b_next = Boolean(e.target.checked);
                        var s_next = b_next ? 'true' : 'false';
                        o_live_edit.touch(o_cur.pos, o_cur.pos + o_cur.text.length, 'bool', [b_next]);
                        if (o_cur.text !== s_next) {
                            o_live_edit.applySingleUndoEdit(o_cur_model, o_cur.pos, o_cur.pos + o_cur.text.length, s_next);
                        }
                    });
                }

                o_rec.controlEl = o_control;
                o_inner.appendChild(o_control);

                o_rec.contentWidget = {
                    allowEditorOverflow: false,
                    suppressMouseDown: false,
                    getId: function() {
                        return s_id;
                    },
                    getDomNode: function() {
                        return o_wrapper;
                    },
                    getPosition: function() {
                        return {
                            position: o_rec.position,
                            preference: [window.monaco.editor.ContentWidgetPositionPreference.EXACT],
                            positionAffinity: window.monaco.editor.PositionAffinity.LeftOfInjectedText
                        };
                    }
                };

                o_editor.addContentWidget(o_rec.contentWidget);
                return o_rec;
            };

            var updateWidgetRecord = function(o_rec, o_spec) {
                o_rec.position = o_spec.position;
                o_rec.domNode.style.height = getEditorLineHeight() + 'px';
                if (o_rec.type === 'color') {
                    o_rec.hex = o_spec.hex;
                    o_rec.transform = o_spec.transform;
                    if (!o_rec.controlEl._colorPicker) {
                        o_rec.controlEl.dataset.hex = o_spec.hex;
                        o_rec.controlEl.dataset.transform = o_spec.transform;
                        o_rec.controlEl.style.backgroundColor = o_spec.hex;
                    }
                } else if (o_rec.type === 'slider') {
                    o_rec.min = o_spec.min;
                    o_rec.max = o_spec.max;
                    if (o_rec.controlEl._sliderBaseline === null) {
                        if (document.activeElement !== o_rec.controlEl && o_rec.controlEl.value !== String(o_spec.value)) {
                            o_rec.controlEl.value = o_spec.value;
                        }
                        if (o_rec.controlEl.min !== String(o_spec.min)) {
                            o_rec.controlEl.min = o_spec.min;
                        }
                        if (o_rec.controlEl.max !== String(o_spec.max)) {
                            o_rec.controlEl.max = o_spec.max;
                        }
                    }
                } else if (o_rec.type === 'checkbox') {
                    o_rec.checked = o_spec.checked;
                    if (o_rec.controlEl.checked !== o_spec.checked) {
                        o_rec.controlEl.checked = o_spec.checked;
                    }
                }
                if (typeof o_editor.layoutContentWidget === 'function') {
                    o_editor.layoutContentWidget(o_rec.contentWidget);
                }
            };

            var scanModelWidgets = function(o_model) {
                if (!o_model || o_model.isDisposed()) {
                    return [];
                }
                var s_text = o_model.getValue();
                var a_specs = [];
                INLINE_WIDGET_RE.lastIndex = 0;
                var o_match;
                while ((o_match = INLINE_WIDGET_RE.exec(s_text)) !== null) {
                    if (a_specs.length >= MAX_INLINE_WIDGETS) {
                        break;
                    }
                    var n_end_offset = o_match.index + o_match[0].length;
                    var o_end_pos = o_model.getPositionAt(n_end_offset);
                    if (o_match[3] !== undefined) {
                        var s_transform = normalizeTransform(o_match[2]);
                        var n_color_offset = o_match.index + o_match[1].length;
                        a_specs.push({
                            type: 'color',
                            offset: n_color_offset,
                            position: o_model.getPositionAt(n_color_offset),
                            endPosition: o_end_pos,
                            hex: computeColorHex(o_match[3], o_match[4], o_match[5], s_transform),
                            transform: s_transform
                        });
                    } else if (o_match[9] !== undefined) {
                        var n_slider_offset = o_match.index + o_match[6].length;
                        a_specs.push({
                            type: 'slider',
                            offset: n_slider_offset,
                            position: o_model.getPositionAt(n_slider_offset),
                            endPosition: o_end_pos,
                            min: o_match[7] !== undefined ? o_match[7] : '0.0',
                            max: o_match[8] !== undefined ? o_match[8] : '1.0',
                            value: o_match[9]
                        });
                    } else if (o_match[11] !== undefined) {
                        var n_cb_offset = o_match.index + o_match[10].length;
                        a_specs.push({
                            type: 'checkbox',
                            offset: n_cb_offset,
                            position: o_model.getPositionAt(n_cb_offset),
                            endPosition: o_end_pos,
                            checked: o_match[11] === 'true'
                        });
                    }
                }
                return a_specs;
            };

            var clearDecorationsFromModel = function(o_model) {
                if (o_model && !o_model.isDisposed() && a_decoration_ids.length > 0) {
                    o_model.deltaDecorations(a_decoration_ids, []);
                }
                a_decoration_ids = [];
            };

            var refresh = function() {
                var o_model = o_editor.getModel();
                if (!o_model || o_model.isDisposed()) {
                    closeColorPicker();
                    for (var r = 0; r < a_active_records.length; r++) {
                        o_editor.removeContentWidget(a_active_records[r].contentWidget);
                    }
                    a_active_records = [];
                    a_decoration_ids = [];
                    return;
                }

                for (var p = 0; p < a_active_records.length; p++) {
                    var o_existing_rec = a_active_records[p];
                    if (o_existing_rec.decorationId && typeof o_model.getDecorationRange === 'function') {
                        var o_dec_range = o_model.getDecorationRange(o_existing_rec.decorationId);
                        if (o_dec_range) {
                            o_existing_rec.position = {
                                lineNumber: o_dec_range.startLineNumber,
                                column: o_dec_range.startColumn
                            };
                        }
                    }
                }

                var a_specs = scanModelWidgets(o_model);
                var a_used = new Array(a_active_records.length);
                var a_next_records = new Array(a_specs.length);

                var findMatchIndex = function(o_spec, f_predicate) {
                    for (var i = 0; i < a_active_records.length; i++) {
                        if (a_used[i]) {
                            continue;
                        }
                        if (f_predicate(a_active_records[i], o_spec)) {
                            return i;
                        }
                    }
                    return -1;
                };

                // Pass 1: preserve active gestures (open color picker or active slider drag)
                for (var s1 = 0; s1 < a_specs.length; s1++) {
                    var o_spec1 = a_specs[s1];
                    var n_idx1 = findMatchIndex(o_spec1, function(rec, spec) {
                        if (rec.type !== spec.type || rec.position.lineNumber !== spec.position.lineNumber) {
                            return false;
                        }
                        if (rec.type === 'color' && rec.controlEl._colorPicker) {
                            return true;
                        }
                        if (rec.type === 'slider' && rec.controlEl._sliderBaseline !== null && rec.min === spec.min && rec.max === spec.max) {
                            return true;
                        }
                        return false;
                    });
                    if (n_idx1 !== -1) {
                        a_used[n_idx1] = true;
                        a_next_records[s1] = a_active_records[n_idx1];
                    }
                }

                // Pass 2: match exact (type, lineNumber, column)
                for (var s2 = 0; s2 < a_specs.length; s2++) {
                    if (a_next_records[s2]) {
                        continue;
                    }
                    var o_spec2 = a_specs[s2];
                    var n_idx2 = findMatchIndex(o_spec2, function(rec, spec) {
                        return (
                            rec.type === spec.type &&
                            rec.position.lineNumber === spec.position.lineNumber &&
                            rec.position.column === spec.position.column
                        );
                    });
                    if (n_idx2 !== -1) {
                        a_used[n_idx2] = true;
                        a_next_records[s2] = a_active_records[n_idx2];
                    }
                }

                // Pass 3: match same type and lineNumber
                for (var s3 = 0; s3 < a_specs.length; s3++) {
                    if (a_next_records[s3]) {
                        continue;
                    }
                    var o_spec3 = a_specs[s3];
                    var n_idx3 = findMatchIndex(o_spec3, function(rec, spec) {
                        return rec.type === spec.type && rec.position.lineNumber === spec.position.lineNumber;
                    });
                    if (n_idx3 !== -1) {
                        a_used[n_idx3] = true;
                        a_next_records[s3] = a_active_records[n_idx3];
                    }
                }

                // Remove unmatched old widgets
                for (var u = 0; u < a_active_records.length; u++) {
                    if (!a_used[u]) {
                        var o_old = a_active_records[u];
                        if (o_old.controlEl && o_old.controlEl._colorPicker) {
                            closeColorPicker();
                        }
                        o_editor.removeContentWidget(o_old.contentWidget);
                    }
                }

                var n_stickiness = (window.monaco.editor.TrackedRangeStickiness && window.monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges) || 1;
                var n_cursor_stop = (window.monaco.editor.InjectedTextCursorStops && window.monaco.editor.InjectedTextCursorStops.None) || 3;
                var a_new_dec_specs = [];

                for (var s = 0; s < a_specs.length; s++) {
                    var o_spec = a_specs[s];
                    a_new_dec_specs.push({
                        range: new window.monaco.Range(
                            o_spec.position.lineNumber,
                            o_spec.position.column,
                            o_spec.endPosition.lineNumber,
                            o_spec.endPosition.column
                        ),
                        options: {
                            description: 'ste-inline-widget-slot',
                            stickiness: n_stickiness,
                            before: {
                                content: '\u00a0',
                                inlineClassName: 'ste-monaco-widget-slot ste-monaco-widget-slot-' + o_spec.type,
                                inlineClassNameAffectsLetterSpacing: true,
                                cursorStops: n_cursor_stop
                            }
                        }
                    });
                }

                var a_new_dec_ids = o_model.deltaDecorations(a_decoration_ids, a_new_dec_specs);

                for (var w = 0; w < a_specs.length; w++) {
                    var o_widget_spec = a_specs[w];
                    if (a_next_records[w]) {
                        updateWidgetRecord(a_next_records[w], o_widget_spec);
                    } else {
                        a_next_records[w] = createWidgetRecord(o_widget_spec, o_model);
                    }
                    a_next_records[w].decorationId = a_new_dec_ids[w] || null;
                }

                a_active_records = a_next_records;
                a_decoration_ids = a_new_dec_ids;
            };

            o_editor.onDidChangeModelContent(function(e) {
                o_live_edit.sync(e, o_editor.getModel());
                refresh();
            });

            if (typeof o_editor.onDidChangeModel === 'function') {
                o_editor.onDidChangeModel(function(e) {
                    closeColorPicker();
                    if (e && e.oldModelUrl && window.monaco.editor.getModel) {
                        var o_old_model = window.monaco.editor.getModel(e.oldModelUrl);
                        if (o_old_model && !o_old_model.isDisposed()) {
                            clearDecorationsFromModel(o_old_model);
                        }
                    } else {
                        a_decoration_ids = [];
                    }
                    for (var r = 0; r < a_active_records.length; r++) {
                        o_editor.removeContentWidget(a_active_records[r].contentWidget);
                    }
                    a_active_records = [];
                    refresh();
                });
            }

            if (typeof o_editor.onDidChangeConfiguration === 'function') {
                o_editor.onDidChangeConfiguration(function() {
                    var n_lh = getEditorLineHeight();
                    for (var i = 0; i < a_active_records.length; i++) {
                        a_active_records[i].domNode.style.height = n_lh + 'px';
                        if (typeof o_editor.layoutContentWidget === 'function') {
                            o_editor.layoutContentWidget(a_active_records[i].contentWidget);
                        }
                    }
                });
            }

            var o_dom_node = typeof o_editor.getDomNode === 'function' ? o_editor.getDomNode() : null;
            if (o_dom_node) {
                o_dom_node.addEventListener('keydown', function(e) {
                    if (!o_live_edit.inGesture()) {
                        return;
                    }
                    var b_mod = /Mac/i.test(navigator.platform) ? e.metaKey : e.ctrlKey;
                    var s_key = (e.key || '').toLowerCase();
                    if (b_mod && (s_key === 'z' || s_key === 'y')) {
                        e.preventDefault();
                        e.stopPropagation();
                    }
                }, true);
            }

            refresh();

            return {
                refresh: refresh,
                closeColorPicker: closeColorPicker,
                isLiveEditActive: function() {
                    return o_live_edit.isActive();
                },
                isInGesture: function() {
                    return o_live_edit.inGesture();
                },
                endLiveEdit: function() {
                    o_live_edit.end();
                },
                cancelLiveEdit: function() {
                    o_live_edit.cancel();
                },
                deactivate: function() {
                    o_live_edit.end();
                }
            };
        },

        refreshInlineWidgets: function() {
            if (this.inlineWidgets && typeof this.inlineWidgets.refresh === 'function') {
                this.inlineWidgets.refresh();
            }
        },

        deactivateInlineWidgets: function() {
            if (this.inlineWidgets && typeof this.inlineWidgets.deactivate === 'function') {
                this.inlineWidgets.deactivate();
            }
        },

        loadMonacoEditor: function(monacoAssetsData) {
            if (this.b_monaco_initialized) {
                return;
            }
            this.b_monaco_initialized = true;

            var self = this;
            var o_script = document.createElement('script');
            o_script.type = 'text/javascript';
            o_script.src = monacoAssetsData.monacoLoader;
            document.head.appendChild(o_script);

            var registerEditorEvents = function() {
                if (!window.gShaderToy || !window.gShaderToy.mPass || !window.gShaderToy.mPass[window.gShaderToy.mActiveDoc]) {
                    setTimeout(registerEditorEvents, 100);
                    return;
                }

                self.setupGlslLanguage(window.monaco);

                // Initialize models for all passes so history and symbols are ready
                for (var p = 0; p < window.gShaderToy.mPass.length; p++) {
                    self.getOrCreateModelForPass(p);
                }

                var o_active_model = self.getOrCreateModelForPass(window.gShaderToy.mActiveDoc);
                var b_is_classic_theme = typeof window.gThemeName !== 'undefined' && window.gThemeName === 'classic';

                self.o_editor_monaco = window.monaco.editor.create(document.getElementById('editor'), {
                    model: o_active_model,
                    language: 'glsl',
                    theme: b_is_classic_theme ? 'vs' : 'vs-dark',
                    mouseWheelZoom: true,
                    showUnused: true,
                    smoothScrolling: true,
                    bracketPairColorization: true
                });

                self.syncTheme = function() {
                    if (window.monaco && window.monaco.editor) {
                        var isClassic = typeof window.gThemeName !== 'undefined' && window.gThemeName === 'classic';
                        window.monaco.editor.setTheme(isClassic ? 'vs' : 'vs-dark');
                    }
                };

                if (window.ToyPlug && window.ToyPlug.editPage) {
                    window.ToyPlug.editPage.o_editor_monaco = self.o_editor_monaco;
                    window.ToyPlug.editPage.syncActiveDocToMonaco = function() { self.syncActiveDocToMonaco(); };
                    window.ToyPlug.editPage.forceSyncMonacoToActiveDoc = function() { self.forceSyncMonacoToActiveDoc(); };
                    window.ToyPlug.editPage.compileShader = function() { self.compileShader(); };
                    window.ToyPlug.editPage.switchPassTab = function(direction) { self.switchPassTab(direction); };
                }

                window.onresize = function() {
                    if (self.o_editor_monaco) {
                        self.o_editor_monaco.layout();
                    }
                };

                var n_validate_timer = null;
                self.o_editor_monaco.onDidChangeModelContent(function() {
                    if (self.b_live_validation_throttled || (self.inlineWidgets && self.inlineWidgets.isInGesture())) {
                        return;
                    }
                    clearTimeout(n_validate_timer);
                    n_validate_timer = setTimeout(function() {
                        self.validateShaderLive(self.o_editor_monaco);
                    }, self.n_live_debounce_ms || 800);
                });

                self.inlineWidgets = self.setupInlineWidgets(self.o_editor_monaco);

                var a_compile_keys = [
                    window.monaco.KeyMod.Alt | window.monaco.KeyCode.Enter
                ];
                if (navigator.platform.match('Mac')) {
                    a_compile_keys.push(window.monaco.KeyMod.CtrlCmd | window.monaco.KeyCode.Enter);
                }

                self.o_editor_monaco.addAction({
                    id: 'shadertoy-compile',
                    label: 'Compile Shader',
                    precondition: 'editorTextFocus',
                    keybindingContext: 'editorTextFocus',
                    keybindings: a_compile_keys,
                    run: function() {
                        if (!self.isMonacoSelected()) {
                            return;
                        }
                        self.compileShader();
                    }
                });

                self.o_editor_monaco.addAction({
                    id: 'shadertoy-save',
                    label: 'Save Shader',
                    precondition: 'editorTextFocus',
                    keybindingContext: 'editorTextFocus',
                    keybindings: [
                        window.monaco.KeyMod.CtrlCmd | window.monaco.KeyCode.KeyS
                    ],
                    run: function() {
                        if (!self.isMonacoSelected()) {
                            return;
                        }
                        self.saveShader();
                    }
                });

                var a_prev_tab_keys = [
                    window.monaco.KeyMod.Alt | window.monaco.KeyCode.LeftArrow
                ];
                var a_next_tab_keys = [
                    window.monaco.KeyMod.Alt | window.monaco.KeyCode.RightArrow
                ];
                if (navigator.platform.match('Mac')) {
                    a_prev_tab_keys.push(window.monaco.KeyMod.CtrlCmd | window.monaco.KeyMod.Alt | window.monaco.KeyCode.LeftArrow);
                    a_next_tab_keys.push(window.monaco.KeyMod.CtrlCmd | window.monaco.KeyMod.Alt | window.monaco.KeyCode.RightArrow);
                }

                self.o_editor_monaco.addAction({
                    id: 'shadertoy-prev-pass-tab',
                    label: 'Previous Pass Tab',
                    precondition: 'editorTextFocus',
                    keybindingContext: 'editorTextFocus',
                    keybindings: a_prev_tab_keys,
                    run: function() {
                        if (!self.isMonacoSelected()) {
                            return;
                        }
                        self.switchPassTab(-1);
                    }
                });

                self.o_editor_monaco.addAction({
                    id: 'shadertoy-next-pass-tab',
                    label: 'Next Pass Tab',
                    precondition: 'editorTextFocus',
                    keybindingContext: 'editorTextFocus',
                    keybindings: a_next_tab_keys,
                    run: function() {
                        if (!self.isMonacoSelected()) {
                            return;
                        }
                        self.switchPassTab(1);
                    }
                });

                var o_monaco_el = document.querySelector('#editor .monaco-editor') || document.querySelector('.monaco-editor');
                if (o_monaco_el) {
                    o_monaco_el.addEventListener('keydown', function(e) {
                        if (!self.isMonacoSelected()) {
                            return;
                        }
                        if (e.key === 's' && (navigator.platform.match('Mac') ? e.metaKey : e.ctrlKey)) {
                            e.preventDefault();
                            self.saveShader();
                        }
                        if (e.key === 'Enter' && (navigator.platform.match('Mac') ? (e.metaKey || e.altKey) : e.altKey)) {
                            e.preventDefault();
                            self.compileShader();
                        }
                        var isArrowLeft = e.key === 'ArrowLeft' || e.key === 'Left' || e.code === 'ArrowLeft';
                        var isArrowRight = e.key === 'ArrowRight' || e.key === 'Right' || e.code === 'ArrowRight';
                        if (!e.shiftKey && (isArrowLeft || isArrowRight)) {
                            var isMac = !!navigator.platform.match('Mac');
                            var isSwitchKey = (e.altKey && !e.ctrlKey && !e.metaKey) || (isMac && e.altKey && e.metaKey);
                            if (isSwitchKey) {
                                e.preventDefault();
                                e.stopPropagation();
                                self.switchPassTab(isArrowLeft ? -1 : 1);
                            }
                        }
                    }, false);
                }

                if (window.ToyPlug && window.ToyPlug.editPage && window.ToyPlug.editPage.f_display_editor) {
                    if (self.isMonacoSelected()) {
                        window.ToyPlug.editPage.f_display_editor('#editor .monaco-editor', true);
                    } else {
                        window.ToyPlug.editPage.f_display_editor('#editor .CodeMirror', false);
                    }
                }

                self.setCompilationErrorsHandler(self.o_editor_monaco);
            };

            o_script.onload = function() {
                window.require.config({ paths: { vs: monacoAssetsData.monacoEditorVSPath } });
                window.require(['vs/editor/editor.main'], registerEditorEvents);
            };

            if (window.ShaderToy && window.ShaderToy.prototype && typeof window.ShaderToy.prototype.SetShaderFromEditor === 'function') {
                var f_SetShaderFromEditor_old = window.ShaderToy.prototype.SetShaderFromEditor;
                window.ShaderToy.prototype.SetShaderFromEditor = function(b_force_compile) {
                    var a_args = Array.prototype.slice.call(arguments);
                    var b_force = b_force_compile;
                    if (self.inlineWidgets && typeof self.inlineWidgets.isLiveEditActive === 'function' && self.inlineWidgets.isLiveEditActive()) {
                        self.inlineWidgets.cancelLiveEdit();
                        b_force = true;
                    }
                    if (a_args.length > 0 || b_force) {
                        a_args[0] = b_force;
                    }
                    return f_SetShaderFromEditor_old.apply(this, a_args);
                };
            }

            if (window.ShaderToy && window.ShaderToy.prototype && typeof window.ShaderToy.prototype.Save === 'function') {
                var f_Save_old = window.ShaderToy.prototype.Save;
                window.ShaderToy.prototype.Save = function() {
                    if (self.isMonacoSelected()) {
                        if (self.inlineWidgets && typeof self.inlineWidgets.endLiveEdit === 'function') {
                            self.inlineWidgets.endLiveEdit();
                        }
                        self.forceSyncMonacoToActiveDoc();
                    }
                    return f_Save_old.apply(this, arguments);
                };
            }

            if (window.ShaderToy && window.ShaderToy.prototype && typeof window.ShaderToy.prototype.KillPass === 'function') {
                var f_KillPass_old = window.ShaderToy.prototype.KillPass;
                window.ShaderToy.prototype.KillPass = function() {
                    if (self.inlineWidgets && typeof self.inlineWidgets.isLiveEditActive === 'function' && self.inlineWidgets.isLiveEditActive()) {
                        self.inlineWidgets.cancelLiveEdit();
                    }
                    return f_KillPass_old.apply(this, arguments);
                };
            }

            if (window.ShaderToy && window.ShaderToy.prototype && typeof window.ShaderToy.prototype.ChangePass === 'function') {
                var f_ChangePass_old = window.ShaderToy.prototype.ChangePass;
                window.ShaderToy.prototype.ChangePass = function(n_id) {
                    var n_prev_active_doc = this.mActiveDoc;
                    var b_monaco_active = self.isMonacoSelected();

                    if (b_monaco_active && self.inlineWidgets && typeof self.inlineWidgets.endLiveEdit === 'function') {
                        self.inlineWidgets.endLiveEdit();
                    }

                    if (b_monaco_active && self.o_editor_monaco && self.o_editor_monaco.getModel) {
                        if (!self.o_view_states) {
                            self.o_view_states = {};
                        }
                        self.o_view_states[n_prev_active_doc] = self.o_editor_monaco.saveViewState();
                        self.forceSyncMonacoToActiveDoc();
                    }

                    var o_result = f_ChangePass_old.apply(this, arguments);

                    if (b_monaco_active) {
                        if (self.o_editor_monaco) {
                            var o_new_model = self.getOrCreateModelForPass(n_id);
                            if (o_new_model) {
                                if (self.o_editor_monaco.getModel() !== o_new_model) {
                                    self.o_editor_monaco.setModel(o_new_model);
                                }
                                if (self.o_view_states && self.o_view_states[n_id]) {
                                    self.o_editor_monaco.restoreViewState(self.o_view_states[n_id]);
                                }
                                self.refreshInlineWidgets();
                                self.o_editor_monaco.focus();
                            }
                        }
                    } else if (self.o_editor_monaco) {
                        self.syncPassDocToMonacoModel(n_prev_active_doc);
                        self.syncPassDocToMonacoModel(n_id);
                    }

                    return o_result;
                };
            }

            if (!document.getElementById('editorManager')) {
                var s_html_editor_choice = [
                    '<div id="editorManager" style="margin-bottom: 5px">',
                    '    <div onclick="ToyPlug.editPage.f_display_editor(\'#editor .CodeMirror\', false)" class="tab"><label>Orginal Shadertoy Editor</label></div>',
                    '    <div onclick="ToyPlug.editPage.f_display_editor(\'#editor .monaco-editor\', true)" class="tab monaco"><label>Monaco</label><button id="monaco-keys-btn" type="button" class="monaco-help-btn" title="Monaco Shortcuts & Features">?</button></div>',
                    '    ',
                    '</div>'
                ].join('\n');

                var o_div_html_editor_choice = document.createElement('div');
                o_div_html_editor_choice.innerHTML = s_html_editor_choice;

                var o_block1 = document.querySelector('.blockEditor, .block1') ||
                    (document.getElementById('passManager') ? document.getElementById('passManager').parentElement : null);
                if (o_block1) {
                    o_block1.insertBefore(o_div_html_editor_choice, o_block1.firstChild);
                }
            } else {
                var o_em = document.getElementById('editorManager');
                if (o_em) {
                    var o_tabs = o_em.querySelectorAll('.tab label');
                    if (o_tabs && o_tabs[1] && o_tabs[1].textContent.indexOf('VScode') !== -1) {
                        o_tabs[1].textContent = 'Monaco';
                    }
                    if (!document.getElementById('monaco-keys-btn')) {
                        var o_btn = document.createElement('button');
                        o_btn.id = 'monaco-keys-btn';
                        o_btn.type = 'button';
                        o_btn.className = 'monaco-help-btn';
                        o_btn.title = 'Monaco Shortcuts & Features';
                        o_btn.innerHTML = '?';
                        var o_monaco_tab = o_em.querySelector('.tab.monaco') || o_em.querySelectorAll('.tab')[1];
                        if (o_monaco_tab) {
                            o_monaco_tab.appendChild(o_btn);
                        } else {
                            o_em.appendChild(o_btn);
                        }
                    }
                }
            }

            var o_keys_btn = document.getElementById('monaco-keys-btn');
            if (o_keys_btn && !o_keys_btn.hasAttribute('data-bound')) {
                o_keys_btn.setAttribute('data-bound', 'true');
                o_keys_btn.addEventListener('click', function(e) {
                    e.preventDefault();
                    e.stopPropagation();
                    self.showShortcutsModal();
                });
            }
        },

        showShortcutsModal: function() {
            var o_modal = document.getElementById('monaco-shortcuts-modal');
            if (o_modal) {
                o_modal.style.display = 'flex';
                return;
            }

            var isMac = /Mac/i.test(navigator.platform);
            var cmdKey = isMac ? 'Cmd' : 'Ctrl';
            var altKey = isMac ? 'Cmd' : 'Alt';

            var s_modal_html = [
                '<div id="monaco-shortcuts-modal">',
                '    <div class="msm-container" onclick="event.stopPropagation()">',
                '        <div class="msm-header">',
                '            <div class="msm-title">⌨️ Monaco Editor — Shortcuts & Features</div>',
                '            <button class="msm-close" type="button" title="Close (Esc)">✕</button>',
                '        </div>',
                '        <div class="msm-body">',
                '            <h3>Shortcuts</h3>',
                '            <div class="msm-grid">',
                '                <div class="msm-item"><span>Compile & Run</span><kbd>' + altKey + ' + Enter</kbd></div>',
                '                <div class="msm-item"><span>Save shader</span><kbd>' + cmdKey + ' + S</kbd></div>',
                '                <div class="msm-item"><span>Switch Pass Tabs</span><kbd>' + (isMac ? 'Alt / Cmd + Alt + ← / →' : 'Alt + ← / →') + '</kbd></div>',
                '                <div class="msm-item"><span>Go to Definition</span><kbd>F12 / ' + cmdKey + ' + Click</kbd></div>',
                '                <div class="msm-item"><span>Symbol Outline</span><kbd>' + cmdKey + ' + Shift + O</kbd></div>',
                '                <div class="msm-item"><span>Autocomplete</span><kbd>' + cmdKey + ' + Space</kbd></div>',
                '                <div class="msm-item"><span>Signature Help</span><kbd>( , / ' + cmdKey + ' + Shift + Space</kbd></div>',
                '                <div class="msm-item"><span>Command Palette</span><kbd>F1</kbd></div>',
                '                <div class="msm-item"><span>Find / Replace</span><kbd>' + cmdKey + ' + F / ' + cmdKey + ' + H</kbd></div>',
                '                <div class="msm-item"><span>Undo / Redo</span><kbd>' + cmdKey + ' + Z / ' + cmdKey + ' + Y</kbd></div>',
                '                <div class="msm-item"><span>Zoom Font</span><kbd>' + cmdKey + ' + Scroll</kbd></div>',
                '            </div>',
                '            <h3>Features</h3>',
                '            <div class="msm-features">',
                '                <div class="msm-feat-card">',
                '                    <strong>⚡ Live Error Diagnostics</strong>',
                '                    <p>Background GLSL syntax & type validation while typing (debounced) with accurate squiggles and error tooltips.</p>',
                '                </div>',
                '                <div class="msm-feat-card">',
                '                    <strong>🔍 Go to Definition & Outline</strong>',
                '                    <p>Instant navigation to user-defined functions, structs, #define macros, and variables, plus Quick Open outline.</p>',
                '                </div>',
                '                <div class="msm-feat-card">',
                '                    <strong>💡 Hover Documentation</strong>',
                '                    <p>Hover over any GLSL function, swizzle, uniform (iResolution, iTime, etc.), or input channel to see docs & formulas.</p>',
                '                </div>',
                '                <div class="msm-feat-card">',
                '                    <strong>📑 Independent Pass Tabs</strong>',
                '                    <p>Switching tabs (Image, Buffers, Common, Sound) preserves independent cursor, scroll position, and Undo/Redo history.</p>',
                '                </div>',
                '                <div class="msm-feat-card">',
                '                    <strong>🧊 Dynamic Sampler Types</strong>',
                '                    <p>Auto-detects CubeMap (samplerCube), 3D textures, and 2D textures for iChannel0..3 based on active pass inputs.</p>',
                '                </div>',
                '                <div class="msm-feat-card">',
                '                    <strong>📝 IntelliSense & Signature Help</strong>',
                '                    <p>Auto-completion for GLSL built-ins, types, snippets, and live parameter hints with function overloads.</p>',
                '                </div>',
                '                <div class="msm-feat-card">',
                '                    <strong>🎨 Inline Widgets</strong>',
                '                    <p>Live inline controls for <code>/*color*/vec3(...)</code>, <code>/*slider min=0 max=1*/</code>, and <code>/*checkbox*/</code> with zero-recompile uniform updates.</p>',
                '                </div>',
                '            </div>',
                '        </div>',
                '        <div class="msm-footer">',
                '            <span>Tip: Press Esc or click outside to close</span>',
                '            <button class="msm-close-btn" type="button">Close</button>',
                '        </div>',
                '    </div>',
                '</div>'
            ].join('\n');

            var o_wrapper = document.createElement('div');
            o_wrapper.innerHTML = s_modal_html;
            var o_modal_el = o_wrapper.firstElementChild;
            document.body.appendChild(o_modal_el);

            var f_close = function() {
                o_modal_el.style.display = 'none';
            };

            o_modal_el.addEventListener('click', f_close);
            var o_close_icon = o_modal_el.querySelector('.msm-close');
            if (o_close_icon) o_close_icon.addEventListener('click', f_close);
            var o_close_btn = o_modal_el.querySelector('.msm-close-btn');
            if (o_close_btn) o_close_btn.addEventListener('click', f_close);

            window.addEventListener('keydown', function(e) {
                if (e.key === 'Escape' && o_modal_el.style.display !== 'none') {
                    f_close();
                }
            });
        }
    };

    window.ToyPlug = window.ToyPlug || {};
    window.ToyPlug.monaco = ToyPlugMonaco;

    ToyPlugMonaco.init();
})();

