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
            // Need to wait for user's shaders to load.
            // This is a hot fix.
            (function waitForShaders() {
                if (getModernShaderRows().length) {
                    return;
                }
                if (document.querySelectorAll('#divShaders tr + tr').length) {
                    this.rebuildList();
                } else {
                    setTimeout(waitForShaders.bind(this), 200);
                }
            }.call(this));
            if (!getModernShaderRows().length) {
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
            this.init();
        }
        /**
         * Initializes component.
         */
        init() {
            document.body.classList.add('alternate-profile');

            this.tilesWrapper = document.createElement('div');
            this.tilesWrapper.classList.add('tiles-wrapper');

            divUser = document.querySelector('#content .divUser');

            var contentEl = document.getElementById('content');
            if (!contentEl) {
                return;
            }

            contentEl.insertBefore(this.tilesWrapper, divUser);

            // Need to wait for user's shaders to load.
            // This is a hot fix.
            (function waitForShaders() {
                if (getShaderRows().length) {
                    this.userShaders = this.getShaders();
                    this.addSecondHeader();
                } else {
                    setTimeout(waitForShaders.bind(this), 200);
                }
            }.call(this));

            //document.body.style = 'overflow: visible';
        }
        /**
         * Parses all shaders from table and converts each to ShaderTile instance.
         *
         * @returns {ShaderTile[]}
         */
        getShaders() {
            var headerCells = getShaderHeaderCells(),
                statusColIndex = -1;

            for (var c = 0; c < headerCells.length; c++) {
                if (headerCells[c].textContent.trim().toLowerCase().indexOf('status') !== -1) {
                    statusColIndex = c;
                    break;
                }
            }

            return helpers
                .collectionToArray(getShaderRows())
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

                    return new ShaderTile(
                        {
                            id: link.replace('/view/', ''),
                            link: link,
                            title: linkElement.textContent.trim(),
                            statusOrginal: status,
                            status: status
                                .replace(/(\s+|\+)/g, '')
                                .toLowerCase()
                        },
                        this
                    );
                }, this)
                .filter(Boolean);
        }
        /**
         * Adds header with links to shaders' groups.
         */
        addSecondHeader() {
            var secondHeaderElement = document.createElement('div'),
                headerAnchors = [],
                originalPartAnchor = document.createElement('a');

            originalPartAnchor.setAttribute('href', '#userData');
            originalPartAnchor.textContent = 'Original part';
            headerAnchors.push(originalPartAnchor);
            helpers
                .collectionToArray(
                    document.querySelectorAll('.tiles-wrapper > ul')
                )
                .forEach((tilesList, i) => {
                    var attr = tilesList.getAttribute('data-status'),
                        anchor = document.createElement('a');

                    tilesList.setAttribute('id', 'toy-list-' + i);
                    anchor.href = '#toy-list-' + i;
                    anchor.textContent = attr;
                    headerAnchors.push(anchor);
                });
            secondHeaderElement.classList.add('toyPlugHeader');
            headerAnchors.forEach((anchor) => {
                secondHeaderElement.appendChild(anchor);
            });
            document.body.prepend(secondHeaderElement);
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
