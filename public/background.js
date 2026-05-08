'use strict';

chrome.tabs.onUpdated.addListener(function (tabId, changeInfo, tab) {
    if (changeInfo.status !== "complete") return;

    if (!tab.url || !tab.url.includes('github.com')) {
        return;
    }

    chrome.tabs.executeScript(tabId, {
        code: `
            (function() {
                var appDiv = document.getElementById('app');
                if (!appDiv) {
                    appDiv = document.createElement('div');
                    appDiv.id = 'app';
                    document.body.appendChild(appDiv);
                }
                appDiv.style.position = 'fixed';
                appDiv.style.top = '0';
                appDiv.style.left = '0';
                appDiv.style.width = '100%';
                appDiv.style.height = '100%';
                appDiv.style.zIndex = '999999';
                appDiv.style.background = 'transparent';
            })();
        `,
        runAt: 'document_start'
    }, function () {
        var cssFiles = [
            'css/index.css',
        ];

        var jsFiles = [
            'js/chunk.js',
            'js/index.js',
        ];

        eachTask([
            function (cb) {
                return eachItem(cssFiles, inject('insertCSS'), cb);
            },
            function (cb) {
                return eachItem(jsFiles, inject('executeScript'), cb);
            }
        ]);

        function inject(fn) {
            return function (file, cb) {
                chrome.tabs[fn](tabId, { file: file, runAt: 'document_end' }, cb);
            };
        }
    });
});

function eachTask(tasks, done) {
    (function next() {
        var index = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : 0;
        if (index === tasks.length) {
            done && done();
        } else {
            tasks[index](function () {
                return next(++index);
            });
        }
    })();
}

function eachItem(arr, iter, done) {
    var tasks = arr.map(function (item) {
        return function (cb) {
            return iter(item, cb);
        };
    });
    return eachTask(tasks, done);
}
