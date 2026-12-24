'use strict';

var DEFAULT_PATTERNS = [
    '*://*/learnCourse/*',
    '*://*/ulearning/*',
    '*://ua.dgut.edu.cn/learnCourse/*',
    '*://*.ulearning.cn/learnCourse/*',
    '*://*.ulearning.com/learnCourse/*'
];

var STORAGE_KEY = 'EZUL_MATCH_PATTERNS';
var SCRIPT_ID = 'ezul-main';
var SCRIPT_JS = ['lib/jquery-3.4.1.min.js', 'content.js'];

function loadPatterns() {
    return new Promise(function (resolve) {
        chrome.storage.local.get(STORAGE_KEY, function (data) {
            var list = data[STORAGE_KEY];
            resolve(Array.isArray(list) && list.length > 0 ? list : DEFAULT_PATTERNS);
        });
    });
}

// 串行化内容脚本注册，避免并发调用导致 Duplicate script ID 错误
var registrationChain = Promise.resolve();

function registerContentScript(patterns) {
    registrationChain = registrationChain
        .catch(function () {})
        .then(function () {
            return chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] })
                .catch(function () { /* 未注册过则忽略 */ })
                .then(function () {
                    return chrome.scripting.registerContentScripts([{
                        id: SCRIPT_ID,
                        matches: patterns,
                        js: SCRIPT_JS,
                        runAt: 'document_start'
                    }]);
                });
        });
    return registrationChain;
}

chrome.runtime.onInstalled.addListener(function () {
    loadPatterns().then(registerContentScript).catch(function (error) {
        console.error('[优学院] 安装时注册内容脚本失败:', error);
    });
});

chrome.runtime.onStartup.addListener(function () {
    loadPatterns().then(registerContentScript).catch(function (error) {
        console.error('[优学院] 启动时注册内容脚本失败:', error);
    });
});

chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message) return;
    if (message.type === 'reloadContent') {
        loadPatterns()
            .then(registerContentScript)
            .then(function () { sendResponse({ ok: true }); })
            .catch(function (error) {
                sendResponse({ ok: false, error: String(error) });
            });
        return true;
    }
    if (message.type !== 'updateMatches') return;

    var core = String(message.core || '').trim();
    var responseSent = false;

    function reply(obj) {
        if (responseSent) return;
        responseSent = true;
        sendResponse(obj);
    }

    (function () {
        var promise;
        if (core) {
            promise = chrome.storage.local.set({ EZUL_MATCH_PATTERNS: [core] });
        } else {
            promise = chrome.storage.local.remove(STORAGE_KEY);
        }
        promise
            .then(loadPatterns)
            .then(function (patterns) {
                return registerContentScript(patterns).then(function () { return patterns; });
            })
            .then(function (patterns) {
                reply({ ok: true, patterns: patterns });
            })
            .catch(function (error) {
                reply({ ok: false, error: String(error) });
            });
    })();

    return true;
});

// 后台脚本每次启动时确保内容脚本已按配置注册
loadPatterns().then(registerContentScript).catch(function (error) {
    console.error('[优学院] 初始化注册内容脚本失败:', error);
});

// ============================================================================
// 题目导出模块：侧边栏开合状态（供网页内自动面板避让）+ 标签页变化通知
// ============================================================================

var EXPORTER_NATIVE_WINDOWS_KEY = 'nativeOpenWindows';

function readNativeOpenWindows() {
    return new Promise(function (resolve) {
        try {
            chrome.storage.session.get(EXPORTER_NATIVE_WINDOWS_KEY, function (stored) {
                var list = stored && stored[EXPORTER_NATIVE_WINDOWS_KEY];
                resolve(new Set(Array.isArray(list) ? list : []));
            });
        } catch (_err) {
            resolve(new Set());
        }
    });
}

function writeNativeOpenWindows(set) {
    return new Promise(function (resolve) {
        try {
            var data = {};
            data[EXPORTER_NATIVE_WINDOWS_KEY] = Array.from(set);
            chrome.storage.session.set(data, function () { resolve(); });
        } catch (_err) {
            resolve();
        }
    });
}

function notifyWindowTabs(windowId, message) {
    try {
        chrome.tabs.query({ windowId: windowId }, function (tabs) {
            (tabs || []).forEach(function (tab) {
                if (tab.id === undefined || tab.id === null) return;
                try {
                    var p = chrome.tabs.sendMessage(tab.id, message);
                    if (p && typeof p.catch === 'function') p.catch(function () {});
                } catch (_err) {
                    /* 页面没有内容脚本时忽略 */
                }
            });
        });
    } catch (_err) {
        /* 忽略 */
    }
}

function notifyTabSync(tabId) {
    if (tabId === undefined || tabId === null) return;
    try {
        var p = chrome.tabs.sendMessage(tabId, { type: 'up-sync' });
        if (p && typeof p.catch === 'function') p.catch(function () {});
    } catch (_err) {
        /* 页面没有内容脚本时忽略 */
    }
}

function markNativeOpen(windowId, open) {
    if (windowId === undefined || windowId === null) return Promise.resolve();
    return readNativeOpenWindows().then(function (set) {
        if (open) set.add(windowId);
        else set.delete(windowId);
        return writeNativeOpenWindows(set);
    }).then(function () {
        notifyWindowTabs(windowId, { type: 'up-native-state', open: Boolean(open) });
    });
}

if (chrome.sidePanel && chrome.sidePanel.onOpened) {
    chrome.sidePanel.onOpened.addListener(function (info) {
        var windowId = info && info.windowId;
        markNativeOpen(windowId, true).catch(function () {});
    });
}

if (chrome.sidePanel && chrome.sidePanel.onClosed) {
    chrome.sidePanel.onClosed.addListener(function (info) {
        var windowId = info && info.windowId;
        markNativeOpen(windowId, false).catch(function () {});
    });
}

if (chrome.windows && chrome.windows.onRemoved) {
    chrome.windows.onRemoved.addListener(function (windowId) {
        readNativeOpenWindows().then(function (set) {
            if (set.delete(windowId)) return writeNativeOpenWindows(set);
            return undefined;
        }).catch(function () {});
    });
}

// 标签页地址变化 / 加载完成时通知内容脚本，立即重新判断是否显示面板
if (chrome.tabs && chrome.tabs.onUpdated) {
    chrome.tabs.onUpdated.addListener(function (tabId, changeInfo) {
        if (changeInfo && (changeInfo.url || changeInfo.status === 'complete')) {
            notifyTabSync(tabId);
        }
    });
}

chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || typeof message !== 'object' || message.type !== 'up-sync-query') return undefined;
    var tab = sender && sender.tab ? sender.tab : null;
    readNativeOpenWindows().then(function (set) {
        sendResponse({
            tabId: tab ? tab.id : null,
            windowId: tab ? tab.windowId : null,
            nativeOpen: Boolean(tab && set.has(tab.windowId))
        });
    }).catch(function () {
        sendResponse({ tabId: tab ? tab.id : null, windowId: tab ? tab.windowId : null, nativeOpen: false });
    });
    return true;
});

// 弹窗里点「打开题目导出」/ 关闭侧边栏时由页面直接通知，作为 onOpened / onClosed 的补充
// （Edge 无头模式下 onOpened / onClosed 不一定触发）
chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || typeof message !== 'object' || message.type !== 'up-exporter-sidepanel') return undefined;
    var windowId = message.windowId;
    if (windowId === undefined || windowId === null) windowId = sender && sender.tab ? sender.tab.windowId : null;
    markNativeOpen(windowId, Boolean(message.open)).then(function () {
        sendResponse({ ok: true });
    }).catch(function () {
        sendResponse({ ok: false });
    });
    return true;
});

// 侧边栏页面通过长连接报到：连接断开即表示侧边栏被关闭（比 onClosed 更可靠）
var sidePanelPorts = new Map();

if (chrome.runtime && chrome.runtime.onConnect) {
    chrome.runtime.onConnect.addListener(function (port) {
        if (!port || port.name !== 'exporter-sidepanel') return;
        var entry = { windowId: null };
        sidePanelPorts.set(port, entry);
        port.onMessage.addListener(function (msg) {
            if (!msg || msg.type !== 'window') return;
            var windowId = msg.windowId;
            if (windowId === undefined || windowId === null) return;
            entry.windowId = windowId;
            markNativeOpen(windowId, true).catch(function () {});
        });
        port.onDisconnect.addListener(function () {
            sidePanelPorts.delete(port);
            if (entry.windowId !== null) {
                markNativeOpen(entry.windowId, false).catch(function () {});
            }
        });
    });
}