/* global window, document */

(function shadertoyPreload() {
    'use strict';

    if (typeof window === 'undefined' || window.__stePreloadInstalled) {
        return;
    }

    var pathname = (window.location && window.location.pathname) || '';
    var search = (window.location && window.location.search) || '';
    if (
        pathname.indexOf('/cdn-cgi/') === 0 ||
        search.indexOf('__cf_chl_') !== -1 ||
        search.indexOf('cf_chl') !== -1
    ) {
        return;
    }

    window.__stePreloadInstalled = true;

    // 1. Restore window.gShaderID from URL if Shadertoy keeps it private in closure scope.
    if (typeof window.gShaderID === 'undefined') {
        var viewMatch = pathname.match(/^\/view\/([A-Za-z0-9]+)/);
        if (viewMatch && viewMatch[1]) {
            window.gShaderID = viewMatch[1];
        } else if (pathname === '/new' || pathname === '/new/') {
            window.gShaderID = null;
        }
    }

    // 2. Restore window.gThemeName via dynamic detection while preserving explicit assignments.
    if (typeof window.gThemeName === 'undefined') {
        var explicitTheme = undefined;

        var detectThemeName = function() {
            if (typeof explicitTheme === 'string' && explicitTheme) {
                return explicitTheme;
            }

            try {
                if (typeof document !== 'undefined') {
                    if (document.documentElement) {
                        var dataTheme = (document.documentElement.getAttribute('data-theme') || '').toLowerCase();
                        if (dataTheme === 'classic' || dataTheme === 'light') {
                            return 'classic';
                        }
                        if (dataTheme === 'dark') {
                            return 'dark';
                        }
                    }

                    var links = document.querySelectorAll('link[rel="stylesheet"]');
                    for (var i = 0; i < links.length; i++) {
                        var href = (links[i].getAttribute('href') || '').toLowerCase();
                        if (href.indexOf('classic') !== -1 || href.indexOf('light') !== -1) {
                            return 'classic';
                        }
                        if (href.indexOf('dark') !== -1) {
                            return 'dark';
                        }
                    }

                    if (document.body && typeof window.getComputedStyle === 'function') {
                        var bg = window.getComputedStyle(document.body).backgroundColor || '';
                        var rgb = bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
                        if (rgb) {
                            var lum = (
                                parseInt(rgb[1], 10) +
                                parseInt(rgb[2], 10) +
                                parseInt(rgb[3], 10)
                            ) / 3;
                            if (lum > 140) {
                                return 'classic';
                            }
                        }
                    }
                }
            } catch (_ignore) {}

            return 'dark';
        };

        try {
            Object.defineProperty(window, 'gThemeName', {
                configurable: true,
                enumerable: true,
                get: detectThemeName,
                set: function(val) {
                    explicitTheme = val;
                }
            });
        } catch (_ignore) {
            window.gThemeName = 'dark';
        }
    }

    // 3. Intercept Shadertoy's internal watch controller constructor & instance.
    function syncInstanceMetadata(instance) {
        if (!instance || typeof instance !== 'object') {
            return;
        }
        if (
            instance.mInfo &&
            typeof instance.mInfo.id === 'string' &&
            instance.mInfo.id &&
            instance.mInfo.id !== '-1'
        ) {
            window.gShaderID = instance.mInfo.id;
        }
    }

    function exposeInstance(instance, Ctor) {
        if (!instance || typeof instance !== 'object') {
            return;
        }
        if (Ctor && !window.ShaderToy) {
            window.ShaderToy = Ctor;
        }
        if (window.gShaderToy !== instance) {
            window.gShaderToy = instance;
        }
        syncInstanceMetadata(instance);
    }

    function wrapProtoMethod(proto, methodName, Ctor) {
        if (
            !proto ||
            typeof proto[methodName] !== 'function' ||
            proto[methodName].__stePreloadWrapped
        ) {
            return;
        }

        var origMethod = proto[methodName];
        var wrapped = function() {
            if (this && typeof this === 'object' && (!Ctor || this instanceof Ctor)) {
                exposeInstance(this, Ctor);
            }
            var result = origMethod.apply(this, arguments);
            if (methodName === 'Load') {
                if (result && typeof result.then === 'function') {
                    var self = this;
                    result.then(
                        function() {
                            syncInstanceMetadata(self);
                        },
                        function() {}
                    );
                } else {
                    syncInstanceMetadata(this);
                }
            }
            return result;
        };

        wrapped.__stePreloadWrapped = true;
        proto[methodName] = wrapped;
    }

    function exposeConstructor(ShaderToyCtor) {
        if (typeof ShaderToyCtor !== 'function') {
            return;
        }

        window.ShaderToy = ShaderToyCtor;

        var proto = ShaderToyCtor.prototype;
        if (!proto) {
            return;
        }

        var hookMethods = [
            'initCaptureUI',
            'setFontSize',
            'Load',
            'startRendering',
            'ChangePass',
            'SetShaderFromEditor',
            'Save',
            'pauseTime',
            'resetTime'
        ];

        for (var i = 0; i < hookMethods.length; i++) {
            wrapProtoMethod(proto, hookMethods[i], ShaderToyCtor);
        }
    }

    var origInitWatchCapture = typeof window.initWatchCapture === 'function'
        ? window.initWatchCapture
        : null;

    var wrappedInitWatchCapture = function(ShaderToyCtor) {
        var res;
        if (typeof origInitWatchCapture === 'function') {
            res = origInitWatchCapture.apply(this, arguments);
        }
        exposeConstructor(ShaderToyCtor);
        return res;
    };

    try {
        Object.defineProperty(window, 'initWatchCapture', {
            configurable: true,
            enumerable: true,
            get: function() {
                return wrappedInitWatchCapture;
            },
            set: function(fn) {
                if (typeof fn === 'function' && fn !== wrappedInitWatchCapture) {
                    origInitWatchCapture = fn;
                }
            }
        });
    } catch (_ignore) {}

    // 4. Provide a backwards-compatible iLoadShader shim if removed from window.
    if (typeof window.iLoadShader === 'undefined') {
        var iLoadShaderShim = function(shaderPayload) {
            var st = window.gShaderToy;
            var shaderObj = Array.isArray(shaderPayload) ? shaderPayload[0] : shaderPayload;
            if (st && shaderObj && typeof st.Load === 'function') {
                var loadResult = st.Load(shaderObj, false);
                if (loadResult && typeof loadResult.then === 'function') {
                    return loadResult.then(function(res) {
                        if (typeof st.CompileLoaded === 'function') {
                            st.CompileLoaded();
                        }
                        return res;
                    });
                }
                if (typeof st.CompileLoaded === 'function') {
                    st.CompileLoaded();
                }
                return loadResult;
            }
            return undefined;
        };
        iLoadShaderShim.__steShim = true;
        window.iLoadShader = iLoadShaderShim;
    }
})();
