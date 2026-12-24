'use strict';

var BG_OPEN_URLS = [
    'https://ua.dgut.edu.cn/',
    'https://www.ulearning.cn/'
];

document.addEventListener('DOMContentLoaded', function () {
    var statusEl = document.getElementById('status');

    function flash(text) {
        statusEl.textContent = text;
        setTimeout(function () {
            if (statusEl.textContent === text) statusEl.textContent = '';
        }, 2500);
    }

    document.getElementById('openSite').addEventListener('click', function () {
        chrome.tabs.create({ url: BG_OPEN_URLS[0] }, function () {
            window.close();
        });
    });

    document.getElementById('reloadContent').addEventListener('click', function () {
        chrome.runtime.sendMessage({ type: 'reloadContent' }, function (resp) {
            if (chrome.runtime.lastError) {
                flash('失败：' + chrome.runtime.lastError.message);
                return;
            }
            flash(resp && resp.ok ? '已重新加载 ✅' : '失败：' + (resp ? resp.error : '未知'));
        });
    });

    document.getElementById('openExporter').addEventListener('click', function () {
        if (!chrome.sidePanel || !chrome.sidePanel.open) {
            flash('当前浏览器不支持侧边栏');
            return;
        }
        chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
            var tab = tabs && tabs[0];
            if (!tab || tab.windowId === undefined) {
                flash('未找到当前标签页');
                return;
            }
            try {
                var p = chrome.sidePanel.open({ windowId: tab.windowId });
                if (p && typeof p.then === 'function') {
                    p.then(function () {
                        chrome.runtime.sendMessage(
                            { type: 'up-exporter-sidepanel', open: true, windowId: tab.windowId },
                            function () {
                                // 忽略无接收方等错误，直接关闭弹窗
                                void chrome.runtime.lastError;
                                window.close();
                            }
                        );
                    }).catch(function (err) {
                        flash('打开失败：' + (err && err.message ? err.message : err));
                    });
                } else {
                    chrome.runtime.sendMessage(
                        { type: 'up-exporter-sidepanel', open: true, windowId: tab.windowId },
                        function () {
                            void chrome.runtime.lastError;
                            window.close();
                        }
                    );
                }
            } catch (err) {
                flash('打开失败：' + (err && err.message ? err.message : err));
            }
        });
    });
});
