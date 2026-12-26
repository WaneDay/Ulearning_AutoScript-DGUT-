(function () {
    'use strict';

    // ============================================================================
    // 全局状态变量
    // ============================================================================

    var autoAnswering = false;
    var checkingModal = false;
    var pageid = '';
    var answerCache = {};
    var lastNavigatedPage = '';
    var lastNavigateTime = 0;

    // ============================================================================
    // 配置管理器
    // ============================================================================
    var ConfigManager = {
        defaults: {
            playbackRate: 1.50,
            enableAutoPlay: true,
            enableAutoMute: true,
            enableAutoChangeRate: true,
            enableAutoFillAnswer: true,
            enableAutoShowAnswer: true,
            enableAutoAnswerChoices: true,
            enableAutoAnswerJudges: true,
            enableAutoAnswerFills: true
        },

        current: {},
        storageKey: 'EZUL_CONFIG',

        init: function () {
            console.log('[配置管理器] 初始化...');
            this.loadFromStorage();
            return this;
        },

        loadFromStorage: function () {
            try {
                var savedConfig = localStorage.getItem(this.storageKey);
                if (savedConfig) {
                    this.current = JSON.parse(savedConfig);
                    console.log('[配置管理器] 配置已从本地存储加载');
                } else {
                    if (this.migrateFromOldFormat()) {
                        console.log('[配置管理器] 配置已从旧格式迁移');
                    } else {
                        this.current = Object.assign({}, this.defaults);
                        console.log('[配置管理器] 使用默认配置');
                    }
                }
            } catch (error) {
                console.error('[配置管理器] 加载配置失败:', error);
                this.current = Object.assign({}, this.defaults);
            }
            return this.current;
        },

        migrateFromOldFormat: function () {
            try {
                if (localStorage.getItem('EZUL') !== 'EliotZhang、BrushJIM') {
                    return false;
                }
                console.log('[配置管理器] 检测到旧格式配置，开始迁移...');
                var oldToNewMap = {
                    'EAM': 'enableAutoMute',
                    'EACR': 'enableAutoChangeRate',
                    'EAP': 'enableAutoPlay',
                    'EASA': 'enableAutoShowAnswer',
                    'EAAC': 'enableAutoAnswerChoices',
                    'EAAJ': 'enableAutoAnswerJudges',
                    'EAAF': 'enableAutoAnswerFills',
                    'EAFA': 'enableAutoFillAnswer',
                    'APRC': 'playbackRate'
                };
                var migratedConfig = Object.assign({}, this.defaults);
                var hasMigration = false;
                for (var oldKey in oldToNewMap) {
                    if (oldKey === 'APRC') continue;
                    var newKey = oldToNewMap[oldKey];
                    var oldValue = localStorage.getItem(oldKey);
                    if (oldValue !== null) {
                        migratedConfig[newKey] = (oldValue === 't');
                        hasMigration = true;
                    }
                }
                var playbackRateValue = localStorage.getItem('APRC');
                if (playbackRateValue !== null) {
                    migratedConfig.playbackRate = parseFloat(playbackRateValue) || this.defaults.playbackRate;
                    hasMigration = true;
                }
                if (hasMigration) {
                    this.current = migratedConfig;
                    this.saveToStorage();
                    return true;
                }
                return false;
            } catch (error) {
                console.error('[配置管理器] 迁移旧格式配置失败:', error);
                return false;
            }
        },

        saveToStorage: function () {
            try {
                localStorage.setItem(this.storageKey, JSON.stringify(this.current));
                localStorage.setItem('EZUL', 'EliotZhang、BrushJIM');
                console.log('[配置管理器] 配置已保存到本地存储');
                return true;
            } catch (error) {
                console.error('[配置管理器] 保存配置失败:', error);
                return false;
            }
        },

        get: function (key, defaultValue) {
            return this.current[key] !== undefined ? this.current[key] : defaultValue;
        },

        set: function (key, value) {
            this.current[key] = value;
            return this;
        },

        setAll: function (config) {
            Object.assign(this.current, config);
            return this;
        },

        resetToDefaults: function () {
            this.current = Object.assign({}, this.defaults);
            return this;
        },

        getAll: function () {
            return Object.assign({}, this.current);
        }
    };

    // 初始化配置并导出快捷访问变量
    var config = ConfigManager.init();

    function getConfig(key, defaultValue) {
        return config.get(key, defaultValue);
    }

    var ENABLE_AUTO_PLAY = getConfig('enableAutoPlay', true);
    var ENABLE_AUTO_MUTE = getConfig('enableAutoMute', true);
    var ENABLE_AUTO_CHANGE_RATE = getConfig('enableAutoChangeRate', true);
    var ENABLE_AUTO_FILL_ANSWER = getConfig('enableAutoFillAnswer', true);
    var ENABLE_AUTO_SHOW_ANSWER = getConfig('enableAutoShowAnswer', true);
    var ENABLE_AUTO_ANSWER_CHOICES = getConfig('enableAutoAnswerChoices', true);
    var ENABLE_AUTO_ANSWER_JUDGES = getConfig('enableAutoAnswerJudges', true);
    var ENABLE_AUTO_ANSWER_FILLS = getConfig('enableAutoAnswerFills', true);
    var PLAYBACK_RATE = getConfig('playbackRate', 1.50);

    // ============================================================================
    // 日志管理器
    // ============================================================================
    var Logger = {
        levels: { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3 },
        currentLevel: 1,

        setLevel: function (level) {
            if (this.levels[level] !== undefined) {
                this.currentLevel = this.levels[level];
                this.info('[日志管理器] 日志级别设置为:', level);
            }
        },

        debug: function () {
            if (this.currentLevel <= this.levels.DEBUG) {
                console.log.apply(console, ['[优学院-DEBUG]'].concat(Array.prototype.slice.call(arguments)));
            }
        },

        info: function () {
            if (this.currentLevel <= this.levels.INFO) {
                console.log.apply(console, ['[优学院-INFO]'].concat(Array.prototype.slice.call(arguments)));
            }
        },

        warn: function () {
            if (this.currentLevel <= this.levels.WARN) {
                console.warn.apply(console, ['[优学院-WARN]'].concat(Array.prototype.slice.call(arguments)));
            }
        },

        error: function () {
            if (this.currentLevel <= this.levels.ERROR) {
                console.error.apply(console, ['[优学院-ERROR]'].concat(Array.prototype.slice.call(arguments)));
            }
        }
    };

    // ============================================================================
    // API 请求辅助函数（替代原脚本中的同步 AJAX）
    // ============================================================================

    function getCookieValue(name) {
        try {
            var match = document.cookie.match(new RegExp('(?:^|;\\s*)' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=([^;]*)'));
            return match ? decodeURIComponent(match[1]) : '';
        } catch (_err) {
            return '';
        }
    }

    function getApiAuthHeaders() {
        var token = getCookieValue('token') || getCookieValue('AUTHORIZATION');
        var headers = {
            'Accept': 'application/json, text/plain, */*'
        };
        if (token) {
            headers['Authorization'] = token;
            headers['AUTHORIZATION'] = token;
            headers['ua-authorization'] = token;
            headers['UA-AUTHORIZATION'] = token;
        }
        return headers;
    }

    function extractAnswerListFromResponse(result) {
        if (!result || typeof result !== 'object') return null;
        var list = result.correctAnswerList;
        if ((list === undefined || list === null) && result.data && typeof result.data === 'object') {
            list = result.data.correctAnswerList;
        }
        if (list === undefined || list === null) return null;
        if (!Array.isArray(list)) list = [list];
        if (list.length === 0) return null;
        return list.map(function (item) {
            return item === null || item === undefined ? '' : String(item);
        });
    }

    async function fetchJsonWithTimeout(url, options, timeoutMs) {
        var controller = null;
        var timer = null;
        var opts = options || {};
        try {
            if (typeof AbortController !== 'undefined') {
                controller = new AbortController();
                timer = setTimeout(function () { controller.abort(); }, timeoutMs || 6000);
                opts.signal = controller.signal;
            }
            var response = await fetch(url, opts);
            if (!response.ok) throw new Error('HTTP ' + response.status);
            return await response.json();
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    /**
     * 从接口获取题目答案
     * 兼容东莞理工学院 /uaapi 代理接口、优学院新版/旧版接口。
     * @param {string} questionId - 题目ID
     * @returns {Promise<Array|null>} 答案列表或 null
     */
    async function fetchAnswerFromAPI(questionId) {
        if (!questionId) return null;
        var idStr = String(questionId);
        var parentId = String(pageid || '');
        var headers = getApiAuthHeaders();
        var origin = location.origin;
        var attempts = [
            {
                method: 'GET',
                url: origin + '/uaapi/questionAnswer/' + encodeURIComponent(idStr) + '?parentId=' + encodeURIComponent(parentId)
            },
            {
                method: 'POST',
                url: origin + '/api/v2/learnQuestion/getQuestionAnswer',
                body: { questionId: idStr, parentId: parentId }
            },
            {
                method: 'POST',
                url: origin + '/learnQuestion/getQuestionAnswer',
                body: { questionId: idStr, parentId: parentId }
            },
            {
                method: 'GET',
                url: 'https://api.ulearning.cn/questionAnswer/' + encodeURIComponent(idStr) + '?parentId=' + encodeURIComponent(parentId)
            }
        ];

        for (var i = 0; i < attempts.length; i++) {
            var item = attempts[i];
            try {
                var opts = {
                    method: item.method,
                    headers: Object.assign({}, headers),
                    credentials: 'include'
                };
                if (item.body) {
                    opts.headers['Content-Type'] = 'application/json;charset=UTF-8';
                    opts.body = JSON.stringify(item.body);
                }
                var result = await fetchJsonWithTimeout(item.url, opts, 6000);
                var answerList = extractAnswerListFromResponse(result);
                if (answerList) return answerList;
            } catch (_err) {
                /* 当前接口不可用时自动尝试下一个 */
            }
        }
        return null;
    }

    // ============================================================================
    // DOM 答案提取辅助函数
    // ============================================================================

    function RemoveDuplicatedItem(arr) {
        for (var i = 0; i < arr.length - 1; i++) {
            for (var j = i + 1; j < arr.length; j++) {
                if (arr[i] == arr[j]) {
                    arr.splice(j, 1);
                    j--;
                }
            }
        }
        return arr;
    }

    function Escape2Html(str) {
        var arrEntities = { 'lt': '<', 'gt': '>', 'nbsp': ' ', 'amp': '&', 'quot': '"' };
        return str.replace(/&(lt|gt|nbsp|amp|quot);/ig, function (all, t) { return arrEntities[t]; });
    }

    function DelHtmlTag(str) {
        return str.replace(/(<[^>]+>|\\n|\\r)/g, " ");
    }

    function getQuestionIdFromElement(element) {
        var id = $(element).attr('id') || '';
        var match = id.match(/^question(\d+)$/);
        return match ? match[1] : '';
    }

    function normalizeChoiceLetters(answer) {
        if (answer === null || answer === undefined) return [];
        var arr = Array.isArray(answer) ? answer : [answer];
        var letters = [];
        for (var i = 0; i < arr.length; i++) {
            var s = String(arr[i] === null || arr[i] === undefined ? '' : arr[i]).toUpperCase();
            var tokens = s.split(/[^A-Z]+/).filter(function (t) { return t.length > 0; });
            for (var j = 0; j < tokens.length; j++) {
                var token = tokens[j];
                if (token.length === 1) {
                    letters.push(token);
                } else if (/^[A-Z]+$/.test(token)) {
                    var chars = token.split('');
                    for (var k = 0; k < chars.length; k++) letters.push(chars[k]);
                }
            }
        }
        var result = [];
        for (var n = 0; n < letters.length; n++) {
            if (result.indexOf(letters[n]) === -1) result.push(letters[n]);
        }
        return result;
    }

    function normalizeJudgeAnswer(answer) {
        var value = Array.isArray(answer) ? answer[0] : answer;
        var s = String(value === null || value === undefined ? '' : value).trim().toLowerCase();
        if (['true', '正确', '对', '是', '√', 't', 'a', '1', 'yes'].indexOf(s) !== -1) return true;
        if (['false', '错误', '错', '否', '×', 'x', 'f', 'b', '0', 'no'].indexOf(s) !== -1) return false;
        return null;
    }

    function normalizeFillValues(answer) {
        if (answer === null || answer === undefined) return [];
        var arr = Array.isArray(answer) ? answer : [answer];
        var values = [];
        for (var i = 0; i < arr.length; i++) {
            var s = String(arr[i] === null || arr[i] === undefined ? '' : arr[i]);
            s = Escape2Html(s);
            s = DelHtmlTag(s).trim();
            var altIndex = s.indexOf('//');
            if (altIndex >= 0) s = s.substring(0, altIndex).trim();
            values.push(s);
        }
        return values;
    }

    function extractCorrectAnswerTextFromWrapper($q) {
        if (!$q || !$q.length) return '';
        var $answerSpans = $q.find('.correct-answer-area span');
        var text = '';
        if ($answerSpans.length > 0) {
            text = $answerSpans.last().text().trim();
        }
        text = text.replace(/^(?:正确答案|参考答案|答案)\s*[：:]\s*/, '').trim();
        if (text) return text;

        var $area = $q.find('.correct-answer-area').first();
        if ($area.length > 0) {
            text = $area.text().replace(/^(?:正确答案|参考答案|答案)\s*[：:]\s*/, '').trim();
            if (text) return text;
        }

        var $resultText = $q.find('.answer-result-text').first();
        if ($resultText.length > 0) {
            var match = $resultText.text().match(/(?:正确答案|参考答案|答案)\s*[：:]\s*([^\s].*?)(?:\s*你的答案|$)/);
            if (match && match[1]) return match[1].trim();
        }
        return '';
    }

    /**
     * 从当前题目的 DOM 结果区提取正确答案
     * @param {string} questionId - 题目ID
     * @returns {Array|null} 答案数组或 null
     */
    function getAnswerFromDOM(questionId) {
        if (!questionId) return null;
        var $q = $('#question' + questionId).first();
        if (!$q.length) {
            $q = $('.question-wrapper[id="question' + questionId + '"]').first();
        }
        if (!$q.length) return null;

        var text = extractCorrectAnswerTextFromWrapper($q);
        if (!text) return null;

        // 判断题
        if ($q.find('.choice-btn').length > 0) {
            var judge = normalizeJudgeAnswer(text);
            if (judge === null) return null;
            return [judge ? 'true' : 'false'];
        }

        // 选择题（单选/多选）
        if ($q.find('.choice-item .checkbox').length > 0) {
            var letters = normalizeChoiceLetters(text);
            return letters.length > 0 ? letters : null;
        }

        // 填空题 / 简答题 / 完形填空
        var $inputs = $q.find('.blank-input, .cloze-input, textarea, select');
        if ($inputs.length > 1 && /;\s+/.test(text)) {
            var parts = text.split(/;\s+/).filter(function (part) { return part !== ''; });
            if (parts.length > 1) return normalizeFillValues(parts);
        }
        var fills = normalizeFillValues([text]);
        return fills.length > 0 ? fills : null;
    }

    // ============================================================================
    // 异步等待 / 题目状态与答题辅助
    // ============================================================================

    function delay(ms) {
        return new Promise(function (resolve) {
            setTimeout(resolve, ms);
        });
    }

    async function waitUntil(condition, timeoutMs, intervalMs) {
        var timeout = typeof timeoutMs === 'number' ? timeoutMs : 8000;
        var interval = typeof intervalMs === 'number' ? intervalMs : 120;
        var start = Date.now();
        while (Date.now() - start < timeout) {
            try {
                if (condition()) return true;
            } catch (_err) { /* 忽略瞬时 DOM 异常 */ }
            await delay(interval);
        }
        try {
            return !!condition();
        } catch (_err) {
            return false;
        }
    }

    function getQuestionRoot() {
        var $views = $('.question-view');
        if (!$views.length) return $(document);
        if ($views.length === 1) return $views.first();
        var best = $views.first();
        var bestScore = -1;
        $views.each(function () {
            var $view = $(this);
            var $questions = $view.find('.question-wrapper');
            var visibleCount = 0;
            $questions.each(function () {
                if (this.getClientRects && this.getClientRects().length > 0) visibleCount++;
            });
            var score = visibleCount * 1000 + $questions.length;
            if (score > bestScore) {
                bestScore = score;
                best = $view;
            }
        });
        return best;
    }

    // 可作为答题目标的题目（包含综合题的叶子子题，不包含综合题外层壳）
    function getQuestionElements() {
        var $root = getQuestionRoot();
        return $root.find('.question-wrapper').filter(function () {
            return $(this).find('.question-wrapper').length === 0;
        });
    }

    // 页面级顶层题目（综合题只算外层一个；普通题与叶子题一致）
    function getTopLevelQuestions() {
        var $root = getQuestionRoot();
        return $root.find('.question-wrapper').filter(function () {
            return $(this).parents('.question-wrapper').length === 0;
        });
    }

    function getPageOperationArea() {
        var $root = getQuestionRoot();
        if ($root && $root.hasClass && $root.hasClass('question-view')) {
            var $area = $root.children('.question-operation-area').first();
            if ($area.length) return $area;
        }
        return $('.question-view > .question-operation-area').first();
    }

    function getPageSubmitButton() {
        var $area = getPageOperationArea();
        return $area.find('.btn-submit').filter(function () {
            return !$(this).hasClass('btn-video') && !$(this).hasClass('disable');
        }).first();
    }

    function getPageRedoButton() {
        var $area = getPageOperationArea();
        return $area.find('.btn-redo').filter(function () {
            return !$(this).hasClass('disable') && !this.disabled;
        }).first();
    }

    function isPageFinished() {
        var $top = getTopLevelQuestions();
        if ($top.length === 0) return false;
        var allFinished = true;
        $top.each(function () {
            if (!$(this).hasClass('finished')) allFinished = false;
        });
        return allFinished;
    }

    function isPageAllCorrect() {
        var $top = getTopLevelQuestions();
        if ($top.length === 0) return false;
        var $root = getQuestionRoot();
        if ($root.find('.question-wrapper.wrong').length > 0) return false;
        var allRight = true;
        $top.each(function () {
            var $q = $(this);
            if (!$q.hasClass('right') || $q.hasClass('wrong')) allRight = false;
        });
        return allRight;
    }

    function getPageScoreText() {
        var $items = getQuestionRoot().find('.question-setting-panel .question-setting-item .text');
        var score = '';
        $items.each(function () {
            var text = $(this).text().replace(/\s+/g, ' ').trim();
            if (/^\d+(?:\.\d+)?\s*分$/.test(text)) score = text;
        });
        return score;
    }

    function getPageStateSummary() {
        var $top = getTopLevelQuestions();
        var finished = $top.filter('.finished').length;
        var right = $top.filter('.right').length;
        var wrong = $top.filter('.wrong').length;
        return {
            total: $top.length,
            finished: finished,
            right: right,
            wrong: wrong,
            score: getPageScoreText()
        };
    }

    function clickElement(el) {
        if (!el) return;
        try {
            if (typeof el.click === 'function') {
                el.click();
            } else {
                el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
            }
        } catch (_err) {
            /* 忽略单次点击异常 */
        }
    }

    function cacheAnswersFromDOM($questions) {
        $questions.each(function () {
            var id = getQuestionIdFromElement(this);
            if (!id) return;
            var answer = getAnswerFromDOM(id);
            if (answer && answer.length) answerCache[id] = answer;
        });
    }

    async function resolveAnswersForQuestions($questions) {
        var items = [];
        $questions.each(function () {
            var id = getQuestionIdFromElement(this);
            items.push({ id: id, el: this, answer: null });
        });

        await Promise.all(items.map(async function (item) {
            if (!item.id) return;
            if (answerCache[item.id] === undefined) {
                var domAnswer = getAnswerFromDOM(item.id);
                if (domAnswer && answerIsValid(domAnswer)) {
                    answerCache[item.id] = domAnswer;
                } else {
                    var answer = await fetchAnswerFromAPI(item.id);
                    if (!answer || (Array.isArray(answer) && answer.length === 0)) {
                        answer = getAnswerFromDOM(item.id);
                    }
                    if (answer && (!Array.isArray(answer) || answer.length > 0)) {
                        answerCache[item.id] = answer;
                    }
                }
            }
            if (answerCache[item.id] !== undefined) item.answer = answerCache[item.id];
        }));

        return items;
    }

    function renderAnswerHints(answerItems) {
        if (!ENABLE_AUTO_SHOW_ANSWER) return;
        answerItems.forEach(function (item) {
            var $q = $(item.el);
            if (!$q.length) return;
            $q.find('.ezul-answer-hint').remove();
            if (!item.answer) return;
            var $title = $q.find('.question-title-html').first();
            if (!$title.length) return;
            var display = '';
            if ($q.find('.choice-btn').length > 0) {
                var judge = normalizeJudgeAnswer(item.answer);
                display = judge === null ? item.answer.join(', ') : (judge ? '正确' : '错误');
            } else if ($q.find('.choice-item .checkbox').length > 0) {
                var letters = normalizeChoiceLetters(item.answer);
                display = letters.length > 0 ? letters.join(', ') : item.answer.join(', ');
            } else {
                display = normalizeFillValues(item.answer).join(' / ');
            }
            if (!display) return;
            var $hint = $('<span class="ezul-answer-hint"></span>')
                .css('color', '#e5483f')
                .text('答案：' + display);
            $title.after($hint);
        });
    }

    function applyAnswerToQuestion(questionElement, answer) {
        if (!questionElement || answer === null || answer === undefined) return false;
        var $q = $(questionElement);
        if (!answerIsValid(answer)) return false;

        // 单选题 / 多选题
        var $allCheckboxes = $q.find('.choice-item .checkbox');
        if ($allCheckboxes.length > 0) {
            var letters = normalizeChoiceLetters(answer);
            if (letters.length === 0) return false;
            var isSingle = $q.find('.choice-item .checkbox.radio').length > 0;
            var $items = $q.find('.choice-item');
            if (isSingle) {
                var index = letters[0].charCodeAt(0) - 65;
                if (index < 0 || index >= $items.length) return false;
                var $targetCheckbox = $items.eq(index).find('.checkbox').first();
                if (!$targetCheckbox.length) return false;
                if (!$targetCheckbox.hasClass('selected')) {
                    clickElement($targetCheckbox[0]);
                } else if ($q.find('.choice-item .checkbox.selected').length > 1) {
                    // 单选异常残留多选状态时重选目标，让站点的 clickChoice 清空其它项
                    clickElement($targetCheckbox[0]);
                }
                return true;
            }

            var wanted = {};
            for (var i = 0; i < letters.length; i++) wanted[letters[i]] = true;
            var matched = 0;
            $items.each(function (idx) {
                var letter = String.fromCharCode(65 + idx);
                var $checkbox = $(this).find('.checkbox').first();
                if (!$checkbox.length) return;
                if (wanted[letter]) matched++;
                var selected = $checkbox.hasClass('selected');
                var shouldSelect = !!wanted[letter];
                if (shouldSelect !== selected) {
                    clickElement($checkbox[0]);
                }
            });
            return matched > 0;
        }

        // 判断题
        if ($q.find('.choice-btn').length > 0) {
            var judge = normalizeJudgeAnswer(answer);
            if (judge === null) return false;
            var $btn = $q.find(judge ? '.choice-btn.right-btn' : '.choice-btn.wrong-btn').first();
            if (!$btn.length) return false;
            if (!$btn.hasClass('selected')) {
                clickElement($btn[0]);
            }
            return true;
        }

        // 填空题 / 简答题 / 完形填空
        var $inputs = $q.find('.blank-input, .cloze-input, textarea, select');
        if ($inputs.length > 0) {
            var values = normalizeFillValues(answer);
            if (values.length === 0) return false;
            $inputs.each(function (index) {
                var value = values[index] !== undefined ? values[index] : values[0];
                if (value === undefined || value === null) return;
                var $input = $(this);
                if ($input.is('select')) {
                    var matchedValue = null;
                    $input.find('option').each(function () {
                        var optVal = $(this).val();
                        var optText = $(this).text().trim();
                        var plainText = optText.replace(/^[A-Z][.、\s]+/i, '').trim();
                        if (String(optVal) === String(value) || optText === String(value) || plainText === String(value) || optText.indexOf(String(value)) !== -1) {
                            matchedValue = optVal;
                            return false;
                        }
                    });
                    if (matchedValue !== null) $input.val(matchedValue);
                    else $input.val(value);
                } else {
                    $input.val(value);
                }
                try {
                    this.dispatchEvent(new Event('input', { bubbles: true }));
                } catch (_err) { /* 忽略 */ }
                try {
                    this.dispatchEvent(new Event('change', { bubbles: true }));
                } catch (_err) { /* 忽略 */ }
            });
            return true;
        }

        return false;
    }

    function answerIsValid(answer) {
        if (answer === null || answer === undefined) return false;
        if (Array.isArray(answer)) {
            return answer.length > 0 && answer.some(function (item) {
                return item !== null && item !== undefined && String(item).trim() !== '';
            });
        }
        return String(answer).trim() !== '';
    }

    function applyAnswersToQuestions(answerItems) {
        var applied = 0;
        var missing = 0;
        var missingIds = [];
        answerItems.forEach(function (item) {
            if (!item.answer) {
                missing++;
                if (item.id) missingIds.push(item.id);
                return;
            }
            var ok = applyAnswerToQuestion(item.el, item.answer);
            if (ok) {
                applied++;
            } else {
                if (item.id) delete answerCache[item.id];
                missing++;
                if (item.id) missingIds.push(item.id);
            }
        });
        return { applied: applied, missing: missing, missingIds: missingIds };
    }

    // ============================================================================
    // 翻页函数
    // ============================================================================

    function GotoNextPage() {
        if (autoAnswering || !ENABLE_AUTO_PLAY || checkingModal) return;
        getCurrentPageId();

        var topQuestions = getTopLevelQuestions();
        if (topQuestions.length > 0) {
            var allFinished = isPageFinished();
            var allCorrect = isPageAllCorrect();
            if (!allFinished || !allCorrect) {
                Logger.info('题目尚未全部正确，不翻页', getPageStateSummary());
                if (ENABLE_AUTO_FILL_ANSWER) {
                    Logger.info('自动答题已启用，开始处理错题');
                    showAndFillAnswerAsync();
                }
                return;
            }
        }

        var nextPageBtn = $('.mobile-next-page-btn');
        if (nextPageBtn.length === 0) return;

        // 防止异步回调在同一页重复点击翻页
        var now = Date.now();
        if (pageid && lastNavigatedPage === pageid && now - lastNavigateTime < 3000) return;
        lastNavigatedPage = pageid;
        lastNavigateTime = now;

        Logger.info('翻页到下一节');
        nextPageBtn.each(function (k, n) { n.click(); });
        setTimeout(Video, 1000);
    }

    // ============================================================================
    // 视频控制函数
    // ============================================================================

    function Video(func, slept) {
        func = func || {};
        slept = slept || false;

        if (!ENABLE_AUTO_PLAY) return;
        if (autoAnswering) {
            setTimeout(function () { Video({}, true); }, 1000);
            return;
        }
        if (!slept) {
            setTimeout(function () { Video({}, true); }, 3000);
            return;
        }

        var videoElementsTemp = $('video');
        var videoElements = [];
        for (var i = 0; i < videoElementsTemp.length; i++) {
            if (videoElementsTemp[i].src != "") {
                videoElements.push(videoElementsTemp[i]);
            }
        }

        if (videoElements.length === 0) {
            var qw = $('.question-wrapper');
            if (qw.length > 0 && ENABLE_AUTO_FILL_ANSWER) {
                Logger.info('没有视频，但有题目，先处理题目');
                showAndFillAnswerAsync();
            } else {
                GotoNextPage();
            }
            return;
        }

        var videoStatus = [];
        var videoBottomElements = $('div[class="video-bottom"]');
        for (var i = 0; i < videoBottomElements.length; i++) {
            var span = videoBottomElements[i].getElementsByTagName("span")[0];
            if (span) {
                var data_bind = span.getAttribute('data-bind');
                if (data_bind == 'text: $root.i18nMessageText().finished' ||
                    data_bind == 'text: $root.i18nMessageText().viewed' ||
                    data_bind == 'text: $root.i18nMessageText().unviewed') {
                    videoStatus.push(data_bind);
                }
            }
        }

        function video_ctrl(func) {
            for (var i = 0; i < videoElements.length; i++) {
                if (videoStatus[i] == 'text: $root.i18nMessageText().viewed' ||
                    videoStatus[i] == 'text: $root.i18nMessageText().unviewed' ||
                    videoStatus[i] === false) {
                    if (i - 1 >= 0) {
                        if (videoElements[i - 1].currentTime != 0) {
                            if (videoElements[i - 1].paused === true) videoElements[i - 1].play();
                            if (ENABLE_AUTO_MUTE && videoElements[i - 1].muted === false) videoElements[i - 1].muted = true;
                            if (ENABLE_AUTO_CHANGE_RATE && videoElements[i - 1].playbackRate != PLAYBACK_RATE) videoElements[i - 1].playbackRate = PLAYBACK_RATE;
                            break;
                        }
                    }
                    if (videoElements[i].paused === true) videoElements[i].play();
                    if (ENABLE_AUTO_MUTE && videoElements[i].muted === false) videoElements[i].muted = true;
                    if (ENABLE_AUTO_CHANGE_RATE && videoElements[i].playbackRate != PLAYBACK_RATE) videoElements[i].playbackRate = PLAYBACK_RATE;
                    break;
                }
            }
            if (videoStatus[videoStatus.length - 1] == 'text: $root.i18nMessageText().finished' ||
                videoStatus[videoStatus.length - 1] === true) {
                if (videoElements[videoElements.length - 1].currentTime != 0) {
                    if (videoElements[videoElements.length - 1].paused === true) videoElements[videoElements.length - 1].play();
                    if (ENABLE_AUTO_MUTE && videoElements[videoElements.length - 1].muted === false) videoElements[videoElements.length - 1].muted = true;
                    if (ENABLE_AUTO_CHANGE_RATE && videoElements[videoElements.length - 1].playbackRate != PLAYBACK_RATE) videoElements[videoElements.length - 1].playbackRate = PLAYBACK_RATE;
                    setTimeout(func, 2000, func);
                } else {
                    GotoNextPage();
                }
            } else {
                setTimeout(func, 2000, func);
            }
        }

        if (videoElements.length == videoStatus.length) {
            video_ctrl(Video);
        } else {
            videoStatus = [];
            for (var i = 0; i < videoElements.length; i++) {
                videoStatus[i] = false;
                (function (idx) {
                    videoElements[idx].addEventListener("ended", function () {
                        videoStatus[idx] = true;
                    }, true);
                })(i);
            }
            video_ctrl(video_ctrl);
        }
    }

    // ============================================================================
    // 模态框检查函数
    // ============================================================================

    function CheckModal(slept) {
        slept = slept || false;
        if (autoAnswering) return;
        if (!slept) {
            setTimeout(function () { CheckModal(true); }, 5000);
            return;
        }
        checkingModal = true;
        var qw = getTopLevelQuestions();
        if (qw.length > 0 && ENABLE_AUTO_FILL_ANSWER) {
            checkingModal = false;
            showAndFillAnswerAsync();
            return;
        }
        var statModal = $('#statModal');
        if (statModal.length > 0) {
            var ch = statModal[0].getElementsByTagName('button');
            if (ch.length >= 2) ch[1].click();
        }
        var err = $('.mobile-video-error');
        if (err && err.css('display') != 'none') $('.try-again').click();
        var alertModal = document.getElementById("alertModal");
        if (!alertModal) { checkingModal = false; return; }
        if (alertModal.className.match(/\sin/)) {
            var modalType = 'unknown';
            var incompleteDiv = $('div[data-bind*="modalType() == \'incomplete\'"]');
            if (incompleteDiv.length > 0) {
                modalType = 'incomplete';
                Logger.info('检测到题目未完成提示框');
            }
            if (modalType === 'incomplete') {
                var op = $('.modal-operation').children();
                if (op.length >= 2) {
                    Logger.info('点击"留在本页"按钮');
                    op[0].click();
                    setTimeout(function () { ensureQuestionsCompleted(); }, 1000);
                }
            } else {
                var op2 = $('.modal-operation').children();
                if (op2.length >= 2)
                    op2[ENABLE_AUTO_FILL_ANSWER ? 0 : 1].click();
                else {
                    var continueBtn = $('.btn-submit');
                    if (continueBtn.length > 0) {
                        continueBtn.each(function (k, v) {
                            if ($(v).text() != '提交') $(v).click();
                        });
                    }
                }
                if (ENABLE_AUTO_FILL_ANSWER) showAndFillAnswerAsync();
            }
        }
        checkingModal = false;
    }

    function ensureQuestionsCompleted() {
        Logger.info('确保题目完成');
        if (autoAnswering || !ENABLE_AUTO_FILL_ANSWER) return;
        var allQuestions = getTopLevelQuestions();
        if (allQuestions.length === 0) return;

        Logger.info('题目状态：', getPageStateSummary());
        if (!isPageAllCorrect()) {
            Logger.info('发现未完成或存在错题，开始自动答题');
            showAndFillAnswerAsync();
            return;
        }

        Logger.info('所有题目已全部正确');
        var submitBtn = getPageSubmitButton();
        if (submitBtn.length > 0) {
            Logger.info('点击页面提交按钮');
            clickElement(submitBtn[0]);
        }
    }

    // ============================================================================
    // 异步版本的答题流程
    // ============================================================================

    /**
     * 获取当前页面的 pageid
     */
    function getCurrentPageId() {
        var pages = $('.page-item');
        var found = '';
        pages.each(function (k, v) {
            if (found) return;
            var sp = $(v).find('.page-name');
            if (sp.length > 0 && sp[0].className.search('active') >= 0) {
                var pd = $(v).attr('id') || '';
                var match = pd.match(/\d+/);
                if (match) {
                    pageid = match[0];
                    found = pageid;
                }
            }
        });
        return found;
    }

    /**
     * 主答题流程：作答 -> 提交 -> 检查是否全对 -> 有错题则重做 -> 循环直到本页满分
     */
    async function showAndFillAnswerAsync() {
        if (autoAnswering || !ENABLE_AUTO_FILL_ANSWER) return;
        autoAnswering = true;

        try {
            if (!getCurrentPageId()) {
                autoAnswering = false;
                GotoNextPage();
                return;
            }

            if (getTopLevelQuestions().length === 0) {
                autoAnswering = false;
                return;
            }

            if (isPageAllCorrect()) {
                Logger.info('本页题目已全部正确，准备翻页', getPageStateSummary());
                autoAnswering = false;
                if (ENABLE_AUTO_PLAY) GotoNextPage();
                return;
            }

            var maxAttempts = 6;
            var attempt = 0;
            var lastMissing = 0;

            while (attempt < maxAttempts) {
                attempt++;
                Logger.info('自动答题第 ' + attempt + ' 轮', getPageStateSummary());
                var leafQuestions = getQuestionElements();

                // 已完成但有错题：先点页面级“重做”
                if (isPageFinished()) {
                    if (isPageAllCorrect()) break;
                    var $redo = getPageRedoButton();
                    if (!$redo.length) {
                        Logger.warn('检测到错题，但当前没有可用的重做机会/重做按钮', getPageStateSummary());
                        break;
                    }
                    // 重做前先缓存页面上已经展示的正确答案
                    cacheAnswersFromDOM(leafQuestions);
                    Logger.info('发现错题，点击页面级重做');
                    clickElement($redo[0]);

                    var resetOk = await waitUntil(function () {
                        var noFinished = getQuestionRoot().find('.question-wrapper.finished').length === 0;
                        return getPageSubmitButton().length > 0 && noFinished;
                    }, 6000, 120);
                    if (!resetOk) {
                        Logger.warn('重做后等待题目重置超时，继续尝试作答');
                        await delay(500);
                    }
                    leafQuestions = getQuestionElements();
                }

                var answerItems = await resolveAnswersForQuestions(leafQuestions);
                var applyResult = applyAnswersToQuestions(answerItems);
                renderAnswerHints(answerItems);
                lastMissing = applyResult.missing;
                Logger.info('第 ' + attempt + ' 轮作答：已填 ' + applyResult.applied + ' 题，缺失 ' + applyResult.missing + ' 题',
                    applyResult.missingIds.length ? ('缺失题目：' + applyResult.missingIds.join(',')) : '');

                if (!ENABLE_AUTO_PLAY) {
                    Logger.info('未开启自动播放/自动提交，答案已填写，等待手动提交');
                    break;
                }

                await delay(300);
                var $submit = getPageSubmitButton();
                if ($submit.length > 0) {
                    clickElement($submit[0]);
                    Logger.info('已点击页面提交');
                } else if (isPageFinished()) {
                    Logger.info('页面已提交，等待判题结果');
                } else {
                    var ready = await waitUntil(function () {
                        return isPageFinished() || getPageSubmitButton().length > 0;
                    }, 3000, 120);
                    $submit = getPageSubmitButton();
                    if ($submit.length > 0) {
                        clickElement($submit[0]);
                        Logger.info('已点击页面提交');
                    } else if (!isPageFinished()) {
                        Logger.warn('未找到可用的页面提交按钮，停止本轮');
                        break;
                    }
                }

                var finishedOk = await waitUntil(function () {
                    return isPageFinished();
                }, 15000, 150);
                if (!finishedOk) {
                    Logger.warn('等待判题结果超时', getPageStateSummary());
                    await delay(1000);
                }
                await delay(250);

                var summary = getPageStateSummary();
                Logger.info('判题结果：', summary);
                if (isPageAllCorrect()) {
                    Logger.info('本页已全部答对，分数：' + (summary.score || '满分'));
                    break;
                }
                if (lastMissing > 0) {
                    Logger.info('本轮有 ' + lastMissing + ' 题未取到答案，已通过提交展示正确答案，下一轮补充作答');
                }
            }

            if (isPageAllCorrect()) {
                autoAnswering = false;
                if (ENABLE_AUTO_PLAY) GotoNextPage();
                return;
            }

            Logger.warn('自动答题结束但未达到满分，停留在当前页', getPageStateSummary());
            autoAnswering = false;
        } catch (error) {
            Logger.error('自动答题流程异常:', error);
            autoAnswering = false;
        }
    }

    // ============================================================================
    // UI 面板绘制
    // ============================================================================

    function DrawOptionPanel() {
        // 主题 CSS 变量（跟随系统 + 手动切换）
        var themeStyle = document.createElement('style');
        themeStyle.type = 'text/css';
        themeStyle.id = 'ezul-theme-style';
        themeStyle.textContent = [
            ':root {',
            '  --ezul-primary: #ea5947;',
            '  --ezul-primary-hover: #ee7a6c;',
            '  --ezul-primary-active: #ca3725;',
            '  --ezul-primary-soft: #fff0ef;',
            '  --ezul-bg: #ffffff;',
            '  --ezul-border: #e3e3e9;',
            '  --ezul-border-strong: #cbcbd1;',
            '  --ezul-field-bg: #efeff7;',
            '  --ezul-field-hover: #f4f4fa;',
            '  --ezul-link-hover-bg: rgba(239,239,247,.7);',
            '  --ezul-text: #444444;',
            '  --ezul-text-secondary: #969696;',
            '  --ezul-header-fg: #444444;',
            '  --ezul-shadow: 0 2px 8px rgba(0,0,0,.15);',
            '  --ezul-shadow-lg: 0 8px 24px rgba(0,0,0,.18);',
            '  --ezul-danger: #f45642;',
            '  --ezul-danger-bg: #feeeee;',
            '  --ezul-scrollbar-track: transparent;',
            '  --ezul-scrollbar-thumb: rgba(203,203,209,.5);',
            '  --ezul-ball-bg: #ffffff;',
            '  --ezul-ball-text: #444444;',
            '}',
            '.ezul-theme-light {',
            '  --ezul-primary: #ea5947;',
            '  --ezul-primary-hover: #ee7a6c;',
            '  --ezul-primary-active: #ca3725;',
            '  --ezul-primary-soft: #fff0ef;',
            '  --ezul-bg: #ffffff;',
            '  --ezul-border: #e3e3e9;',
            '  --ezul-border-strong: #cbcbd1;',
            '  --ezul-field-bg: #efeff7;',
            '  --ezul-field-hover: #f4f4fa;',
            '  --ezul-link-hover-bg: rgba(239,239,247,.7);',
            '  --ezul-text: #444444;',
            '  --ezul-text-secondary: #969696;',
            '  --ezul-header-fg: #444444;',
            '  --ezul-shadow: 0 2px 8px rgba(0,0,0,.15);',
            '  --ezul-shadow-lg: 0 8px 24px rgba(0,0,0,.18);',
            '  --ezul-danger: #f45642;',
            '  --ezul-danger-bg: #feeeee;',
            '  --ezul-scrollbar-track: transparent;',
            '  --ezul-scrollbar-thumb: rgba(203,203,209,.5);',
            '  --ezul-ball-bg: #ffffff;',
            '  --ezul-ball-text: #444444;',
            '}',
            '.ezul-theme-dark {',
            '  --ezul-primary: #ea5947;',
            '  --ezul-primary-hover: #ee7a6c;',
            '  --ezul-primary-active: #ca3725;',
            '  --ezul-primary-soft: #402322;',
            '  --ezul-bg: #2b2b2b;',
            '  --ezul-border: #404040;',
            '  --ezul-border-strong: #555555;',
            '  --ezul-field-bg: #3a3a3a;',
            '  --ezul-field-hover: #434343;',
            '  --ezul-link-hover-bg: rgba(255,255,255,.06);',
            '  --ezul-text: #f0f0f0;',
            '  --ezul-text-secondary: #aaaaaa;',
            '  --ezul-header-fg: #f0f0f0;',
            '  --ezul-shadow: 0 2px 8px rgba(0,0,0,.45);',
            '  --ezul-shadow-lg: 0 8px 24px rgba(0,0,0,.55);',
            '  --ezul-danger: #ff7a6c;',
            '  --ezul-danger-bg: #40201e;',
            '  --ezul-scrollbar-track: #2b2b2b;',
            '  --ezul-scrollbar-thumb: #555555;',
            '  --ezul-ball-bg: #ffffff;',
            '  --ezul-ball-text: #1a1a1a;',
            '}',
            '@media (prefers-color-scheme: dark) {',
            '  :root:not(.ezul-theme-light):not(.ezul-theme-dark) {',
            '    --ezul-primary: #ea5947;',
            '    --ezul-primary-hover: #ee7a6c;',
            '    --ezul-primary-active: #ca3725;',
            '    --ezul-primary-soft: #402322;',
            '    --ezul-bg: #2b2b2b;',
            '    --ezul-border: #404040;',
            '    --ezul-border-strong: #555555;',
            '    --ezul-field-bg: #3a3a3a;',
            '    --ezul-field-hover: #434343;',
            '    --ezul-link-hover-bg: rgba(255,255,255,.06);',
            '    --ezul-text: #f0f0f0;',
            '    --ezul-text-secondary: #aaaaaa;',
            '    --ezul-header-fg: #f0f0f0;',
            '    --ezul-shadow: 0 2px 8px rgba(0,0,0,.45);',
            '    --ezul-shadow-lg: 0 8px 24px rgba(0,0,0,.55);',
            '    --ezul-danger: #ff7a6c;',
            '    --ezul-danger-bg: #40201e;',
            '    --ezul-scrollbar-track: #2b2b2b;',
            '    --ezul-scrollbar-thumb: #555555;',
            '    --ezul-ball-bg: #ffffff;',
            '    --ezul-ball-text: #1a1a1a;',
            '  }',
            '}'
        ].join('\n');
        document.head.appendChild(themeStyle);

        // WinUI 3 Fluent Design 组件样式
        var style = document.createElement('style');
        style.type = 'text/css';
        style.textContent = [
            '.OptionPanel { position: fixed; top: 20px; right: 20px; z-index: 999999; font-family: "PingFangSC", "Helvetica Neue", "Microsoft YaHei", Arial, sans-serif; font-size: 14px; user-select: none; }',
            'html.up-drawer-open body > .OptionPanel > .OptionPanel { transform: translateX(calc(-1 * var(--up-drawer-width, 380px))); }',
            '@media (max-width: 660px) { html.up-drawer-open body > .OptionPanel > .OptionPanel { opacity: 0; pointer-events: none; transform: none; } }',
            '.DragBall { width: 44px; height: 44px; border-radius: 50%; background: var(--ezul-bg); border: 1px solid var(--ezul-border); color: var(--ezul-text); display: flex; align-items: center; justify-content: center; cursor: move; box-shadow: var(--ezul-shadow); transition: all 0.2s ease; }',
            '.DragBall img { width: 26px; height: 26px; border-radius: 50%; pointer-events: none; }',
            '.DragBall:hover { transform: scale(1.06); box-shadow: var(--ezul-shadow-lg); border-color: var(--ezul-primary); }',
            '.MainPanel { position: relative; background: var(--ezul-bg); border: 1px solid var(--ezul-border); border-radius: 4px; box-shadow: var(--ezul-shadow-lg); width: 260px; max-height: 80vh; overflow-y: auto; overflow-x: hidden; margin-bottom: 10px; }',
            '.MainPanel::before { content: ""; display: block; height: 4px; background: var(--ezul-primary); border-radius: 4px 4px 0 0; }',
            '.card-header { background: var(--ezul-bg); padding: 12px 16px; font-size: 16px; font-weight: 700; color: var(--ezul-header-fg); letter-spacing: 0.5px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--ezul-border); }',
            '.card-badge { color: var(--ezul-primary); font-size: 13px; font-weight: 600; }',
            '.card-body { padding: 0; }',
            '.section { position: relative; }',
            '.section-bar { display: flex; height: 46px; align-items: center; cursor: pointer; background: var(--ezul-bg); border-bottom: 1px solid var(--ezul-border); transition: background 0.2s ease; }',
            '.section:last-child .section-bar { border-bottom: none; }',
            '.section:hover .section-bar { background: var(--ezul-link-hover-bg); }',
            '.sec-label { flex: 0 0 auto; width: 36px; color: var(--ezul-text-secondary); font-size: 13px; font-weight: 600; padding-left: 14px; }',
            '.sec-text { flex: 1; padding-left: 8px; font-size: 15px; font-weight: 600; color: var(--ezul-text); letter-spacing: 0.3px; }',
            '.sec-arrow { padding-right: 16px; font-size: 18px; font-weight: 400; color: var(--ezul-border-strong); transition: transform 0.25s ease; }',
            '.section.open .sec-arrow, .section.pinned .sec-arrow { transform: rotate(90deg); }',
            '.section.open .section-bar, .section.pinned .section-bar { background: var(--ezul-link-hover-bg); border-left: 4px solid var(--ezul-primary); }',
            '.section.open .sec-label, .section.pinned .sec-label { color: var(--ezul-primary); }',
            '.section.open .sec-text, .section.pinned .sec-text { color: var(--ezul-primary); }',
            '.section-body { display: none; padding: 6px 14px 14px; }',
            '.section.open .section-body, .section.pinned .section-body { display: block; animation: ezul-expand 0.18s ease; }',
            '.section:last-child .section-body { padding-bottom: 0; }',
            '.section.section-export .section-body { padding: 6px 14px 12px; }',
            '.export-frame { display: block; width: 100%; height: 300px; border: 0; background: transparent; }',
            '.section.section-export:last-child .section-body { padding-bottom: 12px; }',
            '@keyframes ezul-expand { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: translateY(0); } }',
            '.theme-switch { display: flex; align-items: center; justify-content: space-between; padding: 10px 16px; border-bottom: 1px solid var(--ezul-border); }',
            '.theme-label { font-size: 13px; font-weight: 600; color: var(--ezul-text); }',
            '.theme-opts { display: flex; }',
            '.theme-opts input { display: none; }',
            '.theme-opts label { cursor: pointer; padding: 3px 12px; font-size: 12px; font-weight: 400; color: var(--ezul-text-secondary); border: 1px solid var(--ezul-border); margin-left: 6px; background: var(--ezul-bg); border-radius: 100px; transition: all 0.2s ease; }',
            '.theme-opts label:hover { border-color: var(--ezul-primary); color: var(--ezul-text); }',
            '.theme-opts input:checked + label { background: var(--ezul-primary); color: #ffffff; border-color: var(--ezul-primary); }',
            '.match-btns { display: flex; justify-content: space-between; gap: 8px; margin-top: 12px; }',
            '.match-btns button { flex: 1; min-width: 0; margin: 0; }',
            '.OptionUL { list-style: none; padding: 0; margin: 0; }',
            '.OptionUL li { display: flex; justify-content: space-between; align-items: center; margin: 0; padding: 10px 0; line-height: 1.6; color: var(--ezul-text); border-bottom: 1px dashed var(--ezul-border); }',
            '.OptionUL li:last-child { border-bottom: none; }',
            '.OptionInput[type="checkbox"] { width: 15px; height: 15px; cursor: pointer; accent-color: var(--ezul-primary); }',
            '.OptionInput[type="number"] { width: 70px; height: 30px; padding: 4px 8px; border: 1px solid var(--ezul-border); border-radius: 4px; text-align: center; font-size: 14px; color: var(--ezul-text); background: var(--ezul-bg); font-family: inherit; outline: none; transition: border-color 0.15s ease, box-shadow 0.15s ease; }',
            '.OptionInput[type="number"]:focus { border-color: var(--ezul-primary); box-shadow: 0 0 6px rgba(234,89,71,0.3); }',
            '.rate-slider-li { display: block !important; position: relative; padding: 14px 0 24px !important; }',
            '.rate-slider-li::before { content: "0.25"; color: var(--ezul-text-secondary); font-size: 11px; position: absolute; bottom: 6px; left: 0; }',
            '.rate-slider-li::after { content: "15"; color: var(--ezul-text-secondary); font-size: 11px; position: absolute; bottom: 6px; right: 0; }',
            '.rate-slider-li input { width: 100%; }',
            '.OptionInput[type="range"] { -webkit-appearance: none; appearance: none; height: 20px; background: transparent; cursor: pointer; margin: 0; outline: none; }',
            '.OptionInput[type="range"]::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: var(--ezul-border); }',
            '.OptionInput[type="range"]::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 14px; height: 14px; margin-top: -5px; border-radius: 50%; background: var(--ezul-primary); border: 2px solid #ffffff; box-shadow: 0 1px 3px rgba(0,0,0,0.25); transition: background 0.15s ease; }',
            '.OptionInput[type="range"]::-webkit-slider-thumb:hover { background: var(--ezul-primary-hover); }',
            '.OptionInput[type="range"]:active::-webkit-slider-thumb { background: var(--ezul-primary-active); }',
            '.OptionInput[type="range"]::-moz-range-track { height: 4px; border-radius: 2px; background: var(--ezul-border); }',
            '.OptionInput[type="range"]::-moz-range-progress { height: 4px; border-radius: 2px; background: var(--ezul-primary); }',
            '.OptionInput[type="range"]::-moz-range-thumb { width: 14px; height: 14px; border-radius: 50%; background: var(--ezul-primary); border: 2px solid #ffffff; box-shadow: 0 1px 3px rgba(0,0,0,0.25); transition: background 0.15s ease; }',
            '.OptionInput[type="range"]::-moz-range-thumb:hover { background: var(--ezul-primary-hover); }',
            '.OptionInput[type="text"] { width: 100%; height: 36px; padding: 0 12px; border: none; border-radius: 4px; background: var(--ezul-field-bg); color: var(--ezul-text); font-size: 14px; font-family: inherit; outline: none; transition: box-shadow 0.15s ease; }',
            '.OptionInput[type="text"]:focus { box-shadow: inset 0 1px 1px rgba(0,0,0,0.075), 0 0 8px rgba(170,163,202,0.8); }',
            '.OptionInput[type="text"]::-webkit-input-placeholder { color: var(--ezul-text-secondary); }',
            'button { font-family: inherit; display: inline-block; min-width: 80px; height: 32px; line-height: 30px; font-size: 14px; padding: 0 10px; border-radius: 4px; outline: none; color: #ffffff; vertical-align: middle; background-color: var(--ezul-primary); border: 1px solid var(--ezul-primary); cursor: pointer; transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease; }',
            'button:hover { background-color: var(--ezul-primary-hover); border-color: var(--ezul-primary-hover); }',
            'button:active { background-color: var(--ezul-primary-active); border-color: var(--ezul-primary-active); }',
            'button:disabled { color: #bbb !important; background-color: #ededed !important; border-color: #ededed !important; }',
            '#MainBtn, #MatchResetBtn { min-width: 0; color: var(--ezul-ball-text); background-color: var(--ezul-ball-bg); border-color: var(--ezul-border); }',
            '#MainBtn:hover, #MatchResetBtn:hover { border-color: var(--ezul-primary); }',
            '#MainBtn:active, #MatchResetBtn:active { color: var(--ezul-primary); border-color: var(--ezul-primary); }',
            '#SaveOpBtn, #MatchSaveBtn { font-weight: 600; }',
            '.save-row { display: flex; align-items: stretch; gap: 8px; padding: 14px 16px 14px; }',
            '.save-row button { margin: 0; }',
            '#MainBtn { flex: 0 0 auto; }',
            '#SaveOpBtn { flex: 1; }',
            '.save-hint { display: none; padding: 0 16px 14px; }',
            '.save-hint .WarningText { margin: 0 0 14px; }',
            '.save-row:hover ~ .save-hint, .save-hint.show { display: block; animation: ezul-expand 0.18s ease; }',
            '.WarningText { color: var(--ezul-danger); background: var(--ezul-danger-bg); padding: 10px 14px; border-radius: 4px; border-left: 3px solid var(--ezul-danger); font-size: 12px; line-height: 1.8; }',
            '.MainPanel::-webkit-scrollbar { width: 5px; }',
            '.MainPanel::-webkit-scrollbar-track { background: var(--ezul-scrollbar-track); }',
            '.MainPanel::-webkit-scrollbar-thumb { background: var(--ezul-scrollbar-thumb); border-radius: 5px; }',
            '.MainPanel::-webkit-scrollbar-corner { background: transparent; }',
            '@media (max-width: 768px) { .OptionPanel { top: 10px; right: 10px; } .MainPanel { width: 260px; max-height: 70vh; } }'
        ].join('\n');
        document.head.appendChild(style);

        var root = document.body;
        var panel = document.createElement('div');
        root.appendChild(panel);
        panel.setAttribute('class', 'OptionPanel');

        var html = '<div class="OptionPanel">' +
            '<div class="DragBall"><img src="' + chrome.runtime.getURL('icons/icon.png') + '" alt="" style="width:30px;height:30px;pointer-events:none;"></div>' +
            '<div class="MainPanel">' +
            '<div class="card-header">优学院好舒服啊<span class="card-badge">828</span></div>' +
            '<div class="card-body">' +
            '<div class="theme-switch">' +
            '<span class="theme-label">主题</span>' +
            '<span class="theme-opts">' +
            '<input type="radio" id="ezul-theme-system" name="ezul-theme-radio" value="system"><label for="ezul-theme-system">系统</label>' +
            '<input type="radio" id="ezul-theme-light" name="ezul-theme-radio" value="light"><label for="ezul-theme-light">浅色</label>' +
            '<input type="radio" id="ezul-theme-dark" name="ezul-theme-radio" value="dark"><label for="ezul-theme-dark">深色</label>' +
            '</span>' +
            '</div>' +

            '<div class="section">' +
            '<div class="section-bar"><span class="sec-label">01</span><span class="sec-text">站点匹配</span><span class="sec-arrow">&#8250;</span></div>' +
            '<div class="section-body">' +
            '<ul class="OptionUL">' +
            '<li><input class="OptionInput" id="MatchCore" type="text" style="width:100%;text-align:left;" placeholder="如 ua.dgut.edu.cn/learnCourse/"></li>' +
            '</ul>' +
            '<div class="match-btns">' +
            '<button id="MatchSaveBtn">确认修改</button>' +
            '<button id="MatchResetBtn">恢复默认</button>' +
            '</div>' +
            '</div>' +
            '</div>' +

            '<div class="section">' +
            '<div class="section-bar"><span class="sec-label">02</span><span class="sec-text">视频播放</span><span class="sec-arrow">&#8250;</span></div>' +
            '<div class="section-body">' +
            '<ul class="OptionUL">' +
            '<li>自动翻页、播放视频?<input class="OptionInput" id="AutoPlay" type="checkbox" checked="checked"></li>' +
            '<li>自动静音?<input class="OptionInput" id="AutoMute" type="checkbox" checked="checked"></li>' +
            '<li>自动调整速率(依赖自动播放)?<input class="OptionInput" id="AutoPlayRate" type="checkbox" checked="checked"></li>' +
            '<li>播放速率<input class="OptionInput" id="AutoPlayRateChange" type="number" value="1.50" step="0.25" min="0.25" max="15.00"></li>' +
            '<li class="rate-slider-li"><input class="OptionInput" id="AutoPlayRateSlider" type="range" min="0.25" max="15.00" step="0.25" value="1.50"></li>' +
            '</ul>' +
            '</div>' +
            '</div>' +

            '<div class="section">' +
            '<div class="section-bar"><span class="sec-label">03</span><span class="sec-text">自动作答</span><span class="sec-arrow">&#8250;</span></div>' +
            '<div class="section-body">' +
            '<ul class="OptionUL">' +
            '<li>自动作答(总开关)?<input class="OptionInput" id="AutoAnswer" type="checkbox" checked="checked"></li>' +
            '<li>自动显示答案?<input class="OptionInput" id="AutoShowAnswer" type="checkbox" checked="checked"></li>' +
            '<li>自动作答选择题?<input class="OptionInput" id="AutoAnswerChoices" type="checkbox" checked="checked"></li>' +
            '<li>自动作答判断题?<input class="OptionInput" id="AutoAnswerJudges" type="checkbox" checked="checked"></li>' +
            '<li>自动作答填空、简答题?<input class="OptionInput" id="AutoAnswerFills" type="checkbox" checked="checked"></li>' +
            '</ul>' +
            '</div>' +
            '</div>' +

            '<div class="section section-export">' +
            '<div class="section-bar"><span class="sec-label">04</span><span class="sec-text">导出题目</span><span class="sec-arrow">&#8250;</span></div>' +
            '<div class="section-body">' +
            '<iframe id="EzulExportFrame" class="export-frame" title="优学院题目导出"></iframe>' +
            '</div>' +
            '</div>' +

            '<div class="save-row">' +
            '<button id="MainBtn">隐藏</button>' +
            '<button id="SaveOpBtn">保存设置并刷新脚本</button>' +
            '</div>' +
            '<div class="save-hint">' +
            '<p class="WarningText">若<strong>关闭自动翻页功能</strong>导致<strong>自动作答系列功能失效</strong>请点击<strong>保存设置并刷新脚本按钮！</strong></p>' +
            '<p class="WarningText">若关闭自动翻页功能答完题后请<strong>手动提交！！</strong></p>' +
            '</div>' +
            '</div>' +
            '</div>' +
            '</div>';

        panel.innerHTML = html;
    }

    // ============================================================================
    // 原生 JS 拖拽实现（替代 jQuery UI draggable）
    // ============================================================================

    function makeDraggable(element, containmentSelector) {
        var isDragging = false;
        var wasDragged = false;
        var startX, startY, startLeft, startTop;
        var containmentEl = null;

        element.addEventListener('mousedown', function (e) {
            if (e.button !== 0) return;
            isDragging = true;
            wasDragged = false;
            startX = e.clientX;
            startY = e.clientY;

            var computedStyle = window.getComputedStyle(element);
            startLeft = parseInt(computedStyle.left, 10) || 0;
            startTop = parseInt(computedStyle.top, 10) || 0;

            if (containmentSelector) {
                containmentEl = document.querySelector(containmentSelector);
            }

            e.preventDefault();
        });

        document.addEventListener('mousemove', function (e) {
            if (!isDragging) return;

            var dx = e.clientX - startX;
            var dy = e.clientY - startY;

            if (Math.sqrt(dx * dx + dy * dy) > 3) {
                wasDragged = true;
            }

            var newLeft = startLeft + dx;
            var newTop = startTop + dy;

            if (containmentEl) {
                var containerRect = containmentEl.getBoundingClientRect();
                var elRect = element.getBoundingClientRect();

                if (newLeft < 0) newLeft = 0;
                if (newTop < 0) newTop = 0;
                if (newLeft + elRect.width > containerRect.width) {
                    newLeft = containerRect.width - elRect.width;
                }
                if (newTop + elRect.height > containerRect.height) {
                    newTop = containerRect.height - elRect.height;
                }
            }

            element.style.left = newLeft + 'px';
            element.style.top = newTop + 'px';
        });

        document.addEventListener('mouseup', function () {
            if (!isDragging) return;
            isDragging = false;
        });

        element._wasDragged = function () { return wasDragged; };
    }

    // ============================================================================
    // UI 初始化
    // ============================================================================

    var mainBtn, dragBall, saveOpBtn, MainPanel;
    var matchCoreOp, matchSaveBtn, matchResetBtn;
    var autoPlayOp, autoMuteOp, autoPlayRateOp, autoPlayRateChangeOp, autoPlayRateSliderOp;
    var autoAnswerOp, autoShowAnswerOp, autoAnswerChoicesOp, autoAnswerJudgesOp, autoAnswerFillsOp;
    var panelRouteActive = null;
    var panelRouteWatcherStarted = false;
    var panelRouteLastHref = '';

    // 只在真正的课件学习页显示悬浮面板；lms 门户（课件列表、考试列表等）不显示
    function isOptionPanelRoute() {
        var host = (location.hostname || '').toLowerCase();
        var path = location.pathname || '';
        if (host === 'lms.dgut.edu.cn') {
            return /\/learnCourse\//i.test(path);
        }
        return /\/learnCourse\//i.test(path) || /\/ulearning\//i.test(path);
    }

    function syncOptionPanelRoute() {
        var root = document.querySelector('body > .OptionPanel');
        if (!root) return;
        var active = isOptionPanelRoute();
        if (active) {
            if (panelRouteActive !== true) {
                root.style.display = '';
                if (MainPanel && MainPanel.length) MainPanel.show();
                if (dragBall && dragBall.length) dragBall.hide();
            }
            panelRouteActive = true;
        } else {
            root.style.display = 'none';
            panelRouteActive = false;
        }
    }

    function watchOptionPanelRoute() {
        if (panelRouteWatcherStarted) return;
        panelRouteWatcherStarted = true;
        panelRouteLastHref = location.href;
        window.addEventListener('hashchange', syncOptionPanelRoute);
        window.addEventListener('popstate', syncOptionPanelRoute);
        setInterval(function () {
            if (location.href === panelRouteLastHref) return;
            panelRouteLastHref = location.href;
            syncOptionPanelRoute();
        }, 500);
    }

    function Init() {
        mainBtn = document.getElementById('MainBtn');
        dragBall = $('.DragBall');
        saveOpBtn = document.getElementById('SaveOpBtn');
        MainPanel = $('.MainPanel');
        autoPlayOp = document.getElementById('AutoPlay');
        autoMuteOp = document.getElementById('AutoMute');
        autoPlayRateOp = document.getElementById('AutoPlayRate');
        autoPlayRateChangeOp = document.getElementById('AutoPlayRateChange');
        autoPlayRateSliderOp = document.getElementById('AutoPlayRateSlider');
        autoAnswerOp = document.getElementById('AutoAnswer');
        autoShowAnswerOp = document.getElementById('AutoShowAnswer');
        autoAnswerChoicesOp = document.getElementById('AutoAnswerChoices');
        autoAnswerJudgesOp = document.getElementById('AutoAnswerJudges');
        autoAnswerFillsOp = document.getElementById('AutoAnswerFills');
        matchCoreOp = document.getElementById('MatchCore');
        matchSaveBtn = document.getElementById('MatchSaveBtn');
        matchResetBtn = document.getElementById('MatchResetBtn');

        // 主题切换（同时同步到 chrome.storage.local，题目导出模块会跟随同一明暗设置）
        var THEME_KEY = 'EZUL_THEME';
        var localTheme = '';
        try {
            var storedLocalTheme = localStorage.getItem(THEME_KEY);
            if (storedLocalTheme === 'light' || storedLocalTheme === 'dark' || storedLocalTheme === 'system') {
                localTheme = storedLocalTheme;
            }
        } catch (_err) { /* 忽略 */ }
        var themeTouched = false;

        function normalizeTheme(value) {
            return (value === 'light' || value === 'dark' || value === 'system') ? value : '';
        }

        function applyTheme(theme, persist) {
            theme = normalizeTheme(theme) || 'system';
            var root = document.documentElement;
            root.classList.remove('ezul-theme-light', 'ezul-theme-dark');
            if (theme === 'light') root.classList.add('ezul-theme-light');
            else if (theme === 'dark') root.classList.add('ezul-theme-dark');
            if (persist !== false) {
                try {
                    localStorage.setItem(THEME_KEY, theme);
                } catch (_err) { /* 忽略 */ }
                try {
                    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
                        chrome.storage.local.set({ EZUL_THEME: theme });
                    }
                } catch (_err) { /* 忽略 */ }
            }

            var radios = document.querySelectorAll('input[name="ezul-theme-radio"]');
            radios.forEach(function (radio) {
                radio.checked = (radio.value === theme);
            });
        }

        // 先按本页已保存的设置渲染，随后以扩展里保存的主题为准（这样在不同站点间也保持一致）
        applyTheme(localTheme || 'system', false);
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
            try {
                chrome.storage.local.get(THEME_KEY, function (data) {
                    if (themeTouched) return;
                    var storedTheme = normalizeTheme(data && data[THEME_KEY]);
                    applyTheme(storedTheme || localTheme || 'system', true);
                });
            } catch (_err) {
                applyTheme(localTheme || 'system', true);
            }
        } else {
            applyTheme(localTheme || 'system', true);
        }

        var themeRadios = document.querySelectorAll('input[name="ezul-theme-radio"]');
        themeRadios.forEach(function (radio) {
            radio.addEventListener('change', function () {
                if (this.checked) {
                    themeTouched = true;
                    applyTheme(this.value, true);
                }
            });
        });

        // 原生拖拽
        var dragBallEl = dragBall[0];
        if (dragBallEl) {
            makeDraggable(dragBallEl, '.page-scroller');
        }

        dragBall.hide();

        mainBtn.addEventListener('click', function () {
            MainPanel.hide();
            dragBall.show();
        }, true);

        dragBall.click(function () {
            if (dragBallEl._wasDragged && dragBallEl._wasDragged()) {
                return;
            }
            MainPanel.show();
            dragBall.hide();
        });

        // 01/02 板块：悬停展开，离开即收起
        $('.section').slice(0, 2)
            .on('mouseenter', function () {
                $(this).addClass('open');
            })
            .on('mouseleave', function () {
                $(this).removeClass('open');
            });

        // 03 自动作答、04 导出题目板块：悬停固定展开，离开整个面板或打开其他分区才折叠
        var pinnedSections = $('.section').slice(2);
        var allSections = $('.section');
        var mainPanelEl = MainPanel[0];
        if (mainPanelEl && pinnedSections.length > 0) {
            mainPanelEl.addEventListener('mouseleave', function () {
                pinnedSections.removeClass('pinned');
            });
            allSections.on('mouseenter', function () {
                var current = $(this);
                pinnedSections.not(current).removeClass('pinned');
                if (pinnedSections.index(this) !== -1) current.addClass('pinned');
            });
        }

        // 04 导出题目：内嵌题目导出页面，按内容高度自适应
        var exportFrame = document.getElementById('EzulExportFrame');
        if (exportFrame) {
            var loadExportFrame = function (tabId) {
                try {
                    var query = new URLSearchParams({ inline: '1' });
                    if (tabId !== undefined && tabId !== null) query.set('tabId', String(tabId));
                    exportFrame.src = chrome.runtime.getURL('exporter/panel.html?' + query.toString());
                } catch (_err) {
                    /* 忽略 */
                }
            };
            chrome.runtime.sendMessage({ type: 'up-sync-query' }, function (resp) {
                var lastError = chrome.runtime.lastError;
                loadExportFrame(!lastError && resp ? resp.tabId : null);
            });
            window.addEventListener('message', function (event) {
                if (event.source !== exportFrame.contentWindow) return;
                var data = event.data;
                if (!data || data.source !== 'ulearning-exporter' || data.type !== 'inline-height') return;
                var height = Number(data.height);
                if (!isFinite(height) || height <= 0) return;
                exportFrame.style.height = Math.max(120, Math.min(1000, Math.ceil(height))) + 'px';
            });
        }

        // 悬停 保存/隐藏 按钮行时展开下方提示区（面板级事件委托，稳定可靠）
        var saveHintEl = $('.save-hint');
        var saveRowUiPanel = $('.MainPanel')[0];
        if (saveRowUiPanel && saveHintEl.length > 0) {
            function saveZoneOf(node) {
                if (!node || !node.closest) return null;
                return node.closest('.save-row, .save-hint, #MainBtn, #SaveOpBtn');
            }
            saveRowUiPanel.addEventListener('mouseover', function (e) {
                if (saveZoneOf(e.target)) {
                    saveHintEl.addClass('show');
                }
            });
            saveRowUiPanel.addEventListener('mouseout', function (e) {
                var next = e.relatedTarget;
                if (saveZoneOf(e.target) && !saveZoneOf(next)) {
                    saveHintEl.removeClass('show');
                }
            });
        }

        autoPlayRateChangeOp.addEventListener('change', function () {
            var val = parseFloat(autoPlayRateChangeOp.value);
            if (val > 15.0) autoPlayRateChangeOp.value = 15;
            else if (val < 0.25) autoPlayRateChangeOp.value = 0.25;
        }, true);

        autoPlayRateChangeOp.addEventListener('input', function () {
            var val = parseFloat(autoPlayRateChangeOp.value);
            if (isNaN(val)) return;
            val = Math.min(15, Math.max(0.25, val));
            autoPlayRateSliderOp.value = val;
        }, true);

        autoPlayRateSliderOp.addEventListener('input', function () {
            autoPlayRateChangeOp.value = parseFloat(autoPlayRateSliderOp.value).toFixed(2);
        }, true);

        autoPlayOp.addEventListener('change', function () {
            if (autoPlayOp.checked === false)
                autoMuteOp.checked = autoPlayRateOp.checked = false;
            else
                autoMuteOp.checked = autoPlayRateOp.checked = true;
        });

        autoAnswerOp.addEventListener('change', function () {
            if (autoAnswerOp.checked === false)
                autoAnswerChoicesOp.checked = autoAnswerJudgesOp.checked = autoAnswerFillsOp.checked = autoShowAnswerOp.checked = false;
            else
                autoAnswerChoicesOp.checked = autoAnswerJudgesOp.checked = autoAnswerFillsOp.checked = autoShowAnswerOp.checked = true;
        });

        saveOpBtn.addEventListener('click', function () {
            console.log('[配置管理器] 保存配置...');

            ENABLE_AUTO_MUTE = autoMuteOp.checked;
            ENABLE_AUTO_CHANGE_RATE = autoPlayRateOp.checked;
            ENABLE_AUTO_PLAY = autoPlayOp.checked;
            ENABLE_AUTO_SHOW_ANSWER = autoShowAnswerOp.checked;
            ENABLE_AUTO_ANSWER_CHOICES = autoAnswerChoicesOp.checked;
            ENABLE_AUTO_ANSWER_JUDGES = autoAnswerJudgesOp.checked;
            ENABLE_AUTO_ANSWER_FILLS = autoAnswerFillsOp.checked;

            if (!ENABLE_AUTO_SHOW_ANSWER && !ENABLE_AUTO_ANSWER_CHOICES && !ENABLE_AUTO_ANSWER_JUDGES && !ENABLE_AUTO_ANSWER_FILLS) {
                autoAnswerOp.checked = false;
            }
            ENABLE_AUTO_FILL_ANSWER = autoAnswerOp.checked;
            PLAYBACK_RATE = parseFloat(autoPlayRateChangeOp.value);

            var newConfig = {
                enableAutoMute: ENABLE_AUTO_MUTE,
                enableAutoChangeRate: ENABLE_AUTO_CHANGE_RATE,
                enableAutoPlay: ENABLE_AUTO_PLAY,
                enableAutoShowAnswer: ENABLE_AUTO_SHOW_ANSWER,
                enableAutoAnswerChoices: ENABLE_AUTO_ANSWER_CHOICES,
                enableAutoAnswerJudges: ENABLE_AUTO_ANSWER_JUDGES,
                enableAutoAnswerFills: ENABLE_AUTO_ANSWER_FILLS,
                enableAutoFillAnswer: ENABLE_AUTO_FILL_ANSWER,
                playbackRate: PLAYBACK_RATE
            };

            config.setAll(newConfig);
            config.saveToStorage();

            console.log('[配置管理器] 配置已保存:', newConfig);

            Video({}, true);
            CheckModal(true);
        }, true);

        // 从配置加载到 UI
        console.log('[配置管理器] 加载配置到UI...');
        var currentConfig = config.getAll();

        autoMuteOp.checked = ENABLE_AUTO_MUTE = currentConfig.enableAutoMute;
        autoPlayRateOp.checked = ENABLE_AUTO_CHANGE_RATE = currentConfig.enableAutoChangeRate;
        autoPlayOp.checked = ENABLE_AUTO_PLAY = currentConfig.enableAutoPlay;
        autoShowAnswerOp.checked = ENABLE_AUTO_SHOW_ANSWER = currentConfig.enableAutoShowAnswer;
        autoAnswerChoicesOp.checked = ENABLE_AUTO_ANSWER_CHOICES = currentConfig.enableAutoAnswerChoices;
        autoAnswerJudgesOp.checked = ENABLE_AUTO_ANSWER_JUDGES = currentConfig.enableAutoAnswerJudges;
        autoAnswerFillsOp.checked = ENABLE_AUTO_ANSWER_FILLS = currentConfig.enableAutoAnswerFills;
        autoAnswerOp.checked = ENABLE_AUTO_FILL_ANSWER = currentConfig.enableAutoFillAnswer;
        autoPlayRateChangeOp.value = PLAYBACK_RATE = currentConfig.playbackRate;
        autoPlayRateSliderOp.value = PLAYBACK_RATE;

        console.log('[配置管理器] 配置已加载到UI');

        // ============================================================================
        // 站点匹配模块（修改 "*" 之间的内容，确认后立即生效）
        // ============================================================================

        function extractMatchCore(pattern) {
            return String(pattern || '').trim()
                .replace(/^[a-z][a-z0-9+.-]*:\/\/\*?\.?/i, '')
                .replace(/\*+$/g, '');
        }

        function buildMatchPattern(core) {
            core = String(core || '').trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/\*+$/g, '');
            if (!core) return '';
            return '*://' + core.replace(/\*{2,}/g, '*') + '*';
        }

        chrome.storage.local.get('EZUL_MATCH_PATTERNS', function (data) {
            var list = data['EZUL_MATCH_PATTERNS'];
            if (Array.isArray(list) && list.length > 0) {
                matchCoreOp.value = extractMatchCore(list[0]);
            }
        });

        matchSaveBtn.addEventListener('click', function () {
            var pattern = buildMatchPattern(matchCoreOp.value);
            if (!pattern) return;
            chrome.runtime.sendMessage({ type: 'updateMatches', core: pattern }, function (resp) {
                if (chrome.runtime.lastError || !resp || !resp.ok) return;
                matchCoreOp.value = extractMatchCore(pattern);
                var hostPart = extractMatchCore(pattern).split('/')[0].replace(/^\*\./, '').toLowerCase();
                var hostname = location.hostname.toLowerCase();
                if (hostPart && (hostname === hostPart || hostname.endsWith('.' + hostPart))) {
                    setTimeout(function () { location.reload(); }, 800);
                }
            });
        });

        matchResetBtn.addEventListener('click', function () {
            chrome.runtime.sendMessage({ type: 'updateMatches', core: '' }, function () {
                matchCoreOp.value = '';
            });
        });
    }

    // ============================================================================
    // 主入口
    // ============================================================================

    function Main() {
        try {
            if (isOptionPanelRoute()) {
                DrawOptionPanel();
                Init();
                syncOptionPanelRoute();
                watchOptionPanelRoute();
            }
            Video();
            CheckModal();
        } catch (error) {
            console.error('优学院脚本初始化失败:', error);
            try {
                Video();
                CheckModal();
            } catch (e) {
                console.error('脚本恢复失败:', e);
            }
        }
    }

    // 保持页面活跃（模拟用户活动以避免后台挂起）
    setInterval(function () {
        window.document.dispatchEvent(new Event('mousemove'));
    }, 1000);

    // 延迟启动，等待页面加载
    setTimeout(Main, 3000);

})();
