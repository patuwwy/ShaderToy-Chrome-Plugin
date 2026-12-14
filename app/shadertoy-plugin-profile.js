/* global window, document */
(function shadertoyPluginProfilePage() {
    'use strict';

    /**
     * Location of shader previews.
     *
     * @const {string}
     */
    var SHADER_PREVIEW_LOCATION = '/media/shaders/',
        /**
         * Extension of shader preview.
         *
         * @const {string}
         */
        SHADER_PREVIEW_EXTENSION = '.jpg',
        /**
         * URL of shader.
         *
         * @const {string}
         */
        SHADER_LOCATION = '/view/',
        /**
         * Template for single tile on alternate profile page.
         *
         * @const {string}
         */
        TILE_TEMPLATE =
            '<a href="{shaderUrl}" class="shader-tile">' +
            '<img class="shader-image" src="{previewUrl}"/>' +
            '<span class="shader-name">{shaderTitle}</span></a>',
        STATE_STORAGE_KEY = 'STE-state',
        divUser = null,
        /**
         * Stores Helpers instance.
         *
         * @type {Helpers}
         */
        helpers = null;

    /**
     * Gets shader URL by id.
     *
     * @param {string} id
     * @return {string}
     */
    function getShaderUrlById(id) {
        return SHADER_LOCATION + id;
    }

    /**
     * Gets location of shader preview by id.
     *
     * @param {string} id
     * @return {string}
     */
    function getPreviewUrlById(id) {
        return SHADER_PREVIEW_LOCATION + id + SHADER_PREVIEW_EXTENSION;
    }

    function getModernShaderRows() {
        return document.querySelectorAll('#divShaders .shadersGridBody .shadersGridRow');
    }

    function getShaderRows() {
        var modernRows = getModernShaderRows();
        if (modernRows.length) {
            return modernRows;
        }
        return document.querySelectorAll('#divShaders tr + tr');
    }

    function getShaderHeaderCells() {
        var modernHeaders = document.querySelectorAll('#divShaders .shadersGridHead > *');
        if (modernHeaders.length) {
            return modernHeaders;
        }
        return document.querySelectorAll('#divShaders tr:first-child th, #divShaders tr:first-child td');
    }

    function getShaderLinkElement(row) {
        if (!row) {
            return null;
        }
        return row.querySelector('.tableCellName a') ||
            row.querySelector('td + td a') ||
            row.querySelector('a[href^="/view/"]') ||
            row.querySelector('a');
    }

    function isElementVisible(el) {
        var current = el;

        if (!el || el.isConnected === false) {
            return false;
        }

        while (current && current !== document.body && current !== document.documentElement) {
            if (current.hidden) {
                return false;
            }
            if (typeof window.getComputedStyle === 'function') {
                var style = window.getComputedStyle(current);
                if (style && (style.display === 'none' || style.visibility === 'hidden')) {
                    return false;
                }
            } else if (current.style && (current.style.display === 'none' || current.style.visibility === 'hidden')) {
                return false;
            }
            current = current.parentElement;
        }

        return true;
    }

    function isShadersTabUrl() {
        var search = (window.location && window.location.search) || '';
        var show = '';

        if (typeof window.URLSearchParams === 'function') {
            show = new window.URLSearchParams(search).get('show') || '';
        } else {
            var match = search.match(/[?&]show=([^&]*)/i);
            show = match ? decodeURIComponent(match[1]) : '';
        }

        return !show || show.toLowerCase() === 'shaders';
    }

    function hasVisibleShadersContainer() {
        var divShaders = document.getElementById('divShaders');
        return Boolean(divShaders && isElementVisible(divShaders));
    }

    function isShadersTab() {
        return isShadersTabUrl() && hasVisibleShadersContainer();
    }

    function getVisibleShaderRows() {
        return helpers.collectionToArray(getShaderRows()).filter(isElementVisible);
    }

    /**
     * Gets shader's preview image by id.
     *
     * @param {string} id
     * @returns {Image}
     */
    function createPreviewImageElementById(id) {
        var img = new window.Image();

        img.src = getPreviewUrlById(id);
        return img;
    }

    /**
     * Adds shader previews to the shaders list.
     */
    class SortableShaderList {
        constructor() {
            var attempts = 0,
                maxAttempts = 50;

            // Need to wait for user's shaders to load.
            // This is a hot fix.
            (function waitForShaders() {
                if (!isShadersTab() || getModernShaderRows().length) {
                    return;
                }
                if (document.querySelectorAll('#divShaders tr + tr').length) {
                    this.rebuildList();
                } else if (attempts < maxAttempts) {
                    attempts += 1;
                    setTimeout(waitForShaders.bind(this), 200);
                }
            }.call(this));
            if (isShadersTab() && !getModernShaderRows().length) {
                this.rebuildList();
            }
        }
        /**
         * Adds shaders list sorting on profile page.
         * Adds preview image overlay.
         * Loads preview images of all shaders.
         */
        rebuildList() {
            this.shadersListContainer = document.getElementById('divShaders');
            if (!this.shadersListContainer) {
                return;
            }
            this.shadersTable = this.shadersListContainer.querySelector(
                'table'
            );
            this.shadersListRows = helpers.collectionToArray(
                this.shadersListContainer.querySelectorAll('tr')
            );
            this.shadersListHeadRow = this.shadersListRows[0];
            // Add small preview images to shaders list.
            // Images are shown on hover.
            this.shadersListRows.forEach(function(row, i) {
                if (!i) {
                    return;
                }

                var link = row.querySelector('a');
                if (!link || !link.getAttribute('href')) {
                    return;
                }

                var id = link.getAttribute('href').substr(6),
                    bigImg = createPreviewImageElementById(id);

                bigImg.classList.add('bigPreview');
                link.insertBefore(bigImg, link.firstChild);
            });
        }
    }

    /**
     * Initializes Tiles (alternate profile page view).
     */
    class TilesView {
        constructor() {
            this.contentEl = null;
            this.tilesWrapper = null;
            this.secondHeaderElement = null;
            this.observer = null;
            this.syncTimer = null;
            this.hasMounted = false;
            this.lastRenderSignature = null;
            this.userShaders = [];
            this.boundScheduleSync = this.scheduleSync.bind(this);
            this.boundHandleLocationChange = this.handleLocationChange.bind(this);
            this.init();
        }
        /**
         * Initializes component.
         */
        init() {
            var contentEl = document.getElementById('content'),
                attempts = 0,
                maxAttempts = 50;

            if (!isShadersTab() || !contentEl) {
                return;
            }

            this.contentEl = contentEl;
            this.sync();
            this.observeChanges();

            // Need to wait for user's shaders to load.
            // This is a hot fix.
            (function waitForShaders() {
                if (this.hasMounted || !isShadersTab()) {
                    return;
                }
                this.sync();
                if (!this.hasMounted && attempts < maxAttempts) {
                    attempts += 1;
                    setTimeout(waitForShaders.bind(this), 200);
                }
            }.call(this));

            //document.body.style = 'overflow: visible';
        }
        /**
         * Mounts alternate profile wrapper and body class when shaders are available.
         */
        mount() {
            if (this.hasMounted || !this.contentEl) {
                return;
            }
            document.body.classList.add('alternate-profile');

            this.tilesWrapper = document.createElement('div');
            this.tilesWrapper.classList.add('tiles-wrapper');

            divUser = document.querySelector('#content .divUser');
            this.contentEl.insertBefore(this.tilesWrapper, divUser);
            this.hasMounted = true;
        }
        /**
         * Unmounts alternate profile wrapper and header bar.
         */
        unmount() {
            document.body.classList.remove('alternate-profile');
            if (this.tilesWrapper && this.tilesWrapper.parentNode) {
                this.tilesWrapper.parentNode.removeChild(this.tilesWrapper);
            }
            if (this.secondHeaderElement && this.secondHeaderElement.parentNode) {
                this.secondHeaderElement.parentNode.removeChild(this.secondHeaderElement);
            }
            this.tilesWrapper = null;
            this.secondHeaderElement = null;
            this.hasMounted = false;
            this.lastRenderSignature = null;
            this.userShaders = [];
        }
        /**
         * Extracts normalized shader metadata from row elements.
         *
         * @param {HTMLElement[]} rows
         * @returns {object[]}
         */
        extractShaderEntries(rows) {
            var headerCells = getShaderHeaderCells(),
                statusColIndex = -1;

            for (var c = 0; c < headerCells.length; c++) {
                if (headerCells[c].textContent.trim().toLowerCase().indexOf('status') !== -1) {
                    statusColIndex = c;
                    break;
                }
            }

            return rows
                .map(function parseRow(tr) {
                    var linkElement = getShaderLinkElement(tr);
                    if (!linkElement || !linkElement.getAttribute('href')) {
                        return null;
                    }

                    var link = linkElement.getAttribute('href'),
                        statusCell = (statusColIndex !== -1 && tr.children[statusColIndex])
                            ? tr.children[statusColIndex]
                            : (tr.lastElementChild && tr.lastElementChild.previousElementSibling
                                ? tr.lastElementChild.previousElementSibling.previousElementSibling
                                : null),
                        status = statusCell ? statusCell.textContent.trim() : 'unknown';

                    return {
                        id: link.replace('/view/', ''),
                        link: link,
                        title: linkElement.textContent.trim(),
                        statusOrginal: status,
                        status: status
                            .replace(/(\s+|\+)/g, '')
                            .toLowerCase()
                    };
                })
                .filter(Boolean);
        }
        /**
         * Parses all shaders from table and converts each to ShaderTile instance.
         *
         * @param {object[]} [entries]
         * @returns {ShaderTile[]}
         */
        getShaders(entries) {
            var shaderEntries = entries || this.extractShaderEntries(getVisibleShaderRows());

            return shaderEntries.map(entry => new ShaderTile(entry, this));
        }
        /**
         * Reconciles tile view with current visible/filtered shader rows.
         */
        sync() {
            var entries,
                signature;

            if (!isShadersTab()) {
                if (this.hasMounted) {
                    this.unmount();
                }
                return;
            }

            entries = this.extractShaderEntries(getVisibleShaderRows());
            if (!this.hasMounted) {
                if (!entries.length) {
                    return;
                }
                this.mount();
            }

            signature = JSON.stringify(entries);
            if (signature === this.lastRenderSignature) {
                return;
            }

            this.lastRenderSignature = signature;
            this.tilesWrapper.textContent = '';
            this.userShaders = this.getShaders(entries);
            this.addSecondHeader();
        }
        /**
         * Debounces sync updates triggered by DOM mutations or filter controls.
         *
         * @param {Event} [event]
         */
        scheduleSync(event) {
            if (event && this.tilesWrapper && event.target && this.tilesWrapper.contains(event.target)) {
                return;
            }
            if (this.syncTimer) {
                clearTimeout(this.syncTimer);
            }
            this.syncTimer = setTimeout(() => {
                this.syncTimer = null;
                this.sync();
            }, 30);
        }
        handleLocationChange() {
            this.sync();
        }
        /**
         * Observes shader list mutations and filter UI interactions.
         */
        observeChanges() {
            var divShaders = document.getElementById('divShaders'),
                filterScope = document.querySelector('#content .divUser') || this.contentEl;

            if (divShaders && typeof window.MutationObserver === 'function') {
                this.observer = new window.MutationObserver(this.boundScheduleSync);
                this.observer.observe(divShaders, {
                    childList: true,
                    subtree: true,
                    attributes: true
                });
            }

            if (filterScope) {
                filterScope.addEventListener('input', this.boundScheduleSync, true);
                filterScope.addEventListener('change', this.boundScheduleSync, true);
                filterScope.addEventListener('click', this.boundScheduleSync, true);
            }

            window.addEventListener('popstate', this.boundHandleLocationChange);
        }
        /**
         * Adds header with links to shaders' groups.
         */
        addSecondHeader() {
            var headerAnchors = [],
                originalPartAnchor = document.createElement('a');

            if (!this.secondHeaderElement) {
                this.secondHeaderElement = document.createElement('div');
                this.secondHeaderElement.classList.add('toyPlugHeader');
                document.body.prepend(this.secondHeaderElement);
            }

            this.secondHeaderElement.textContent = '';

            originalPartAnchor.setAttribute('href', '#userData');
            originalPartAnchor.textContent = 'Original part';
            headerAnchors.push(originalPartAnchor);
            helpers
                .collectionToArray(this.tilesWrapper.children)
                .filter(el => el.tagName === 'UL')
                .forEach((tilesList, i) => {
                    var attr = tilesList.getAttribute('data-status'),
                        anchor = document.createElement('a');

                    tilesList.setAttribute('id', 'toy-list-' + i);
                    anchor.href = '#toy-list-' + i;
                    anchor.textContent = attr;
                    headerAnchors.push(anchor);
                });
            headerAnchors.forEach(anchor => {
                this.secondHeaderElement.appendChild(anchor);
            });
        }
    }

    /**
     * ShaderTile constructor.
     *
     * @constructor
     * @param {object} shader
     * @param {*} tilesView
     */
    class ShaderTile {
        constructor(shader, tilesView) {
            this.shader = shader;
            this.tilesView = tilesView;
            this.createHTML();
        }

        /**
         * Creates and adds shader tile element.
         */
        createHTML() {
            var tile = document.createElement('li'),
                escapedStatus = (typeof window.CSS !== 'undefined' && typeof window.CSS.escape === 'function')
                    ? window.CSS.escape(this.shader.status)
                    : String(this.shader.status).replace(/[^a-zA-Z0-9_-]/g, '\\$&'),
                targetElement = this.tilesView.tilesWrapper.querySelector(
                    '.list.' + escapedStatus
                );

            if (!targetElement) {
                let list = document.createElement('ul'),
                    listElement = document.createElement('li');

                list.classList.add('list', this.shader.status);
                list.setAttribute('data-status', this.shader.statusOrginal);
                listElement.appendChild(list);
                this.tilesView.tilesWrapper.appendChild(list);
                targetElement = list;
            }

            tile.classList.add('shader');
            tile.innerHTML = TILE_TEMPLATE.replace(
                '{previewUrl}',
                getPreviewUrlById(this.shader.id)
            )
                .replace('{shaderUrl}', getShaderUrlById(this.shader.id))
                .replace('{shaderTitle}', this.shader.title);
            targetElement.appendChild(tile);
        }
    }

    /**
     * Download button to download all shaders from the profile page
     */
    class ShaderDownload {
        constructor() {
            this.downloadCaption = 'DOWNLOAD ALL SHADERS';
            this.loadingCaption = 'LOADING ';
            this.loading = false;
            this.button = null;
            this.numShaders = 0;
            this.downloadQueue = [];
            this.downloadResults = [];
            this.createDownloadButton();
        }

        createDownloadButton() {
            var me = this,
                section = document.getElementById('userData');

            if (!section) {
                return;
            }

            me.button = document.createElement('div');
            me.button.classList.add('formButtonSmall');
            me.button.classList.add('formButton-extension');
            me.button.style.width = '200px';
            me.button.textContent = me.downloadCaption;
            me.button.onclick = function onDownloadButtonClick() {
                var ids = 0,
                    numRequests = 0,
                    i = 0;

                if (me.loading) {
                    window.alert(
                        'Please wait while we are processing your request!'
                    );
                    return;
                }

                this.textContent = me.loadingCaption;
                ids = helpers
                    .collectionToArray(getShaderRows())
                    .map(function getShaderIdFromURL(tr) {
                        var linkElement = getShaderLinkElement(tr),
                            link = linkElement ? linkElement.getAttribute('href') : '';
                        return link ? link.replace('/view/', '') : '';
                    }, this)
                    .filter(Boolean);
                me.numShaders = ids.length;

                if (ids.length > 0) {
                    me.loading = true;
                    me.downloadQueue = [];
                    me.downloadResults = [];
                    numRequests = Math.ceil(ids.length / 8);
                    for (i = 0; i < numRequests; i++) {
                        me.downloadQueue.push(ids.slice(i * 8, (i + 1) * 8));
                    }
                    me.processQueue();
                } else {
                    this.textContent = me.downloadCaption;
                    window.alert('No shaders found!');
                }
            };
            section.appendChild(me.button);
        }

        processQueue() {
            var me = this,
                request = me.downloadQueue.shift(),
                httpReq,
                str = '';

            me.button.textContent =
                me.loadingCaption +
                ' ' +
                me.downloadResults.length +
                '/' +
                (me.numShaders + 1);

            try {
                httpReq = new window.XMLHttpRequest();
                httpReq.addEventListener(
                    'load',
                    function onResponse(event) {
                        var json = event.target.response;
                        if (json === null) {
                            window.alert('Error loading shader');
                            return;
                        }
                        me.downloadResults = me.downloadResults.concat(json);
                        if (me.downloadQueue.length > 0) {
                            me.processQueue();
                        } else {
                            me.loading = false;
                            me.button.textContent = me.downloadCaption;
                            window.ToyPlug.common.downloadJson(
                                me.downloadResults[0].info.username + '.json',
                                JSON.stringify(me.downloadResults)
                            );
                        }
                    },
                    false
                );
                httpReq.addEventListener(
                    'error',
                    function onRequestError() {
                        window.alert('Error loading shader');
                    },
                    false
                );
                httpReq.open('POST', '/shadertoy', true);
                httpReq.responseType = 'json';
                httpReq.setRequestHeader(
                    'Content-Type',
                    'application/x-www-form-urlencoded'
                );
                str = '{ "shaders" : ["' + request.join('","') + '"] }';
                str = 's=' + encodeURIComponent(str);
                httpReq.send(str);
            } catch (ignore) {}
        }
    }

    /**
     * Provides additional functionality to ShaderToy's profile page view.
     * Redirects to login page if user is not logged anymore.
     *
     * @contructor
     */
    class ToyPlugProfilePage {
        constructor() {
            var stateRaw = window.localStorage.getItem(STATE_STORAGE_KEY),
                state = { alternateProfile: false };

            helpers = new Helpers({});

            if (typeof stateRaw === 'string') {
                try {
                    state = JSON.parse(stateRaw) || state;
                } catch (_ignore) {}
            }

            if (document.head.textContent) {
                if (!isShadersTab()) {
                    return;
                }

                this.sortableShaderList = new SortableShaderList();

                if (state.alternateProfile) {
                    this.tilesView = new TilesView();
                }

                this.shaderDownload = new ShaderDownload();
            } else {
                window.location.href = '/signin';
            }
        }
    }

    /**
     * Common helper function.
     */
    class Helpers {
        constructor(options) {
            Object.keys(options).forEach(function(item) {
                this[item] = options[item];
            });
        }

        /**
         * Converts HTML collection to array.
         *
         * @param {HTMLCollection} collection
         * @returns {HTMLElement[]}
         */
        collectionToArray(collection) {
            return Array.prototype.slice.apply(collection);
        }
    }

    return new ToyPlugProfilePage();
})();
