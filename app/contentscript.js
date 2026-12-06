(function() {
    'use strict';

    /**
     * Main extension script filename.
     *
     * @const {string}
     */
    var MAIN_EXTENSION_FILENAME = 'shadertoy-plugin.js',
        /**
         * Profile page script filename.
         *
         * @const {string}
         */
        PROFILE_EXTENSION_FILENAME = 'shadertoy-plugin-profile.js',
        /**
         * Home page script filename.  Not yet used.
         *
         * @const {string}
         */
        HOME_EXTENSION_FILENAME = 'shadertoy-plugin-home.js',
        /**
         * Code editor extention filename.
         *
         * @const {string}
         */
        CODEMIRROR_EXTENTION_FILENAME = 'add-ons/shadertoy-plugin-codemirror.js',
        /**
         * BBCode button extention filename.
         *
         * @const {string}
         */
        BBCODE_EXTENTION_FILENAME = 'add-ons/shadertoy-plugin-bbcode.js',
        /**
         * Parameters extention filename.
         *
         * @const {string}
         */
        PARAMETERS_EXTENTION_FILENAME = 'add-ons/shadertoy-plugin-parameters.js',
        /**
         * Monaco extension filename.
         *
         * @const {string}
         */
        MONACO_EXTENSION_FILENAME = 'add-ons/shadertoy-plugin-monaco.js',

        COMMON_FILENAME = 'shadertoy-plugin-common.js',
        STATE_STORAGE_KEY = 'STE-state',
        state = {
            enabled: true,
            alternateProfile: false,
            renderMode: 'default'
        };

    /**
     * Load a script directly from our extension.  The script should be
     * listed in the manifest as a web_accessible_resource.
     * The script runs in the page's world, not in the extension's world.
     *
     * @param filename {String} the filename of the script within our extension
     * @param id {String} optional ID to assign to the <script> tag
     */
    function loadScript(filename, id) {
        var script = document.createElement('script');

        script.src = chrome.runtime.getURL(filename);
        script.async = false;

        if (id) {
            script.id = id;
        }

        document.head.appendChild(script);
    }

    const restoreState = () => {
        const storedState = window.localStorage.getItem(STATE_STORAGE_KEY);

        if (storedState) {
            try {
                state = {
                    enabled: true,
                    alternateProfile: false,
                    renderMode: 'default',
                    ...JSON.parse(storedState)
                };
            } catch (_ignore) {}
        }

        onStateUpdate(state);
    };

    const saveState = (newState) => {
        let oldState = state;

        try {
            oldState =
                JSON.parse(window.localStorage.getItem(STATE_STORAGE_KEY)) ||
                state;
        } catch (_ignore) {}

        const changes = Object.keys(newState).reduce(
            (diff, key) =>
                oldState[key] === newState[key]
                    ? diff
                    : {
                          ...diff,
                          [key]: newState[key]
                      },
            {}
        );

        state = newState;

        window.localStorage.setItem(
            STATE_STORAGE_KEY,
            JSON.stringify(newState)
        );

        onStateUpdate(changes);

        if (Object.prototype.hasOwnProperty.call(changes, 'enabled')) {
            window.location.reload();
        }
    };

    const onStateUpdate = (changes) => {
        document.dispatchEvent(
            new CustomEvent('STE:mainState:updated', {
                detail: window.chrome ? changes : cloneInto(changes, window)
            })
        );
    };

    /**
     * Listens to extension messages.
     */
    function bindMessagesListener() {
        chrome.runtime.onMessage.addListener(function(
            request,
            _sender,
            sendResponse
        ) {
            if (!request || !request.data) {
                return;
            }

            if (request.data.get === 'state') {
                restoreState();
                sendResponse(state);
            }

            if (request.data.set) {
                saveState({ ...state, ...request.data.set });
            }
        });
    }

    /**
     * Sends initial message.
     */
    function sendInitialMessage() {
        chrome.runtime.sendMessage(
            {
                present: true
            },
            function() {
                if (chrome.runtime.lastError) {
                    // Ignored: receiver may not be open yet
                }
            }
        );
    }

    function isCloudflareChallengePage() {
        var path = document.location.pathname || '';
        var search = document.location.search || '';
        var title = (document.title || '').toLowerCase();
        var challengePlatformScript = document.querySelector(
            'script[src*="/cdn-cgi/challenge-platform/"]'
        );
        var turnstileScript = document.querySelector(
            'script[src*="challenges.cloudflare.com/turnstile/"]'
        );
        var challengeCSP = document.querySelector(
            'meta[http-equiv="content-security-policy"][content*="challenges.cloudflare.com"]'
        );

        if (path.indexOf('/cdn-cgi/') === 0) {
            return true;
        }

        if (search.indexOf('__cf_chl_') !== -1 || search.indexOf('cf_chl') !== -1) {
            return true;
        }

        if (title.indexOf('just a moment') !== -1) {
            return true;
        }

        return Boolean(
            challengePlatformScript ||
            turnstileScript ||
            challengeCSP ||
            document.getElementById('challenge-form') ||
            document.getElementById('challenge-running') ||
            document.getElementById('challenge-success-text') ||
            document.getElementById('challenge-error-text') ||
            document.querySelector('.cf-challenge')
        );
    }

    /**
     * Loads profile script on profile page.
     */
    function initializeProfilePage() {
        if (document.location.href.match('shadertoy.com/profile')) {
            loadScript(PROFILE_EXTENSION_FILENAME);
        }
    }

    /**
     * Loads profile script on profile page.
     */
    function initializeHomePage() {
        if (document.location.href.match(/shadertoy.com\/?$/)) {
            loadScript(HOME_EXTENSION_FILENAME);
        }
    }

    /**
     * Loads codemirror extention on editing and new shader page
     */
    function initializeCodemirror() {
        if (document.location.href.match(/shadertoy.com\/(new|(view\/.{6}))/)) {
            loadScript(CODEMIRROR_EXTENTION_FILENAME);
        }

    }
    /**
     * Loads codemirror extention on editing and new shader page
     */
    function initializeBBCode() {
        if (document.location.href.match(/shadertoy.com\/(new|(view\/.{6}))/)) {
            loadScript(BBCODE_EXTENTION_FILENAME);
        }
    }
    /**
     * Loads parameters extention
     */
    function initializeParameters() {
        if (document.location.href.match(/shadertoy.com\/(new|(view\/.{6}))/)) {
            loadScript(PARAMETERS_EXTENTION_FILENAME);
        }
    }


    /**
     * Loads monaco extension on editing and new shader page
     */
    function initializeMonaco() {
        if (document.location.href.match(/shadertoy.com\/(new|(view\/.{6}))/)) {
            loadScript(MONACO_EXTENSION_FILENAME);
        }
    }

    /**
     * Initializes extension.
     */
    function init() {
        if (isCloudflareChallengePage()) {
            return;
        }

        bindMessagesListener();
        sendInitialMessage();
        restoreState();

        if (state.enabled === false) {
            return;
        }

        const sendMonacoAssets = () => {
            window.postMessage({
                type: 'MonacoAssetsData', cfg: {
                    monacoLoader: chrome.runtime.getURL('add-ons/monaco/loader.min.js'),
                    monacoEditor: chrome.runtime.getURL('add-ons/monaco/min/vs/editor/editor.main.js'),
                    monacoEditorVSPath: chrome.runtime.getURL('add-ons/monaco/min/vs/editor/editor.main.css').replace('/editor/editor.main.css', '')
                }
            });
        };

        window.addEventListener('message', (event) => {
            if (event.data && event.data.type === 'RequestMonacoAssetsData') {
                sendMonacoAssets();
            }
        });

        setTimeout(sendMonacoAssets, 1000);

        loadScript('scripts/node-sanitize-filename.js');
        loadScript('scripts/jszip-3.1.5.js');
        loadScript('scripts/webm-muxer.js');

        loadScript(MAIN_EXTENSION_FILENAME);

        loadScript(COMMON_FILENAME);

        initializeParameters();
        initializeProfilePage();
        initializeCodemirror();
        initializeMonaco();
        initializeBBCode();
        initializeHomePage();
    }

    if (document.readyState === 'complete') {
        init();
    } else {
        window.addEventListener('load', init);
    }
})();
