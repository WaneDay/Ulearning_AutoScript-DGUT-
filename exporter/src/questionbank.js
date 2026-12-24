// 题库训练导出（lms.dgut.edu.cn「题库训练」）：
// 导出结果与课件章节测试导出保持一致，同样生成「完整 JSON」和「刷题 JSON」两份文件。
//
// 说明：题库训练的正确答案只在提交答案后的接口返回里（result.correctAnswer），
// 因此导出时需要逐题提交一次占位答案，做法与 ulearning-questiontrain-export.user.js 相同。
// 已经拿到的答案会通过 onCheckpoint 交给调用方缓存，下次导出只补没拿到的题。

import { AuthError } from "./api.js";
import { getCleanTextFromHtml, sanitizeFilename, toQuestionBankEntry } from "./core.js";

const QB_TYPE_MAP = { 1: "选择题", 2: "选择题", 3: "填空题", 4: "判断题", 5: "问答题" };
const SUPPORTED_TYPES = new Set([1, 2, 3, 4, 5]);
const AUTH_CODES = new Set([2001, 2101, 2201]);
const PAGE_SIZE = 100;
const ANSWER_DELAY_MS = 220;
const CHECKPOINT_EVERY = 5;
const CONSECUTIVE_FAIL_LIMIT = 10;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 题库训练接口客户端（lms.dgut.edu.cn 的 /utestapi 与 /courseapi）。 */
export class QuestionBankClient {
  constructor({ baseUrl, authorization = "", traceId = "", fetchImpl = null, timeoutMs = 30000 }) {
    this.baseUrl = String(baseUrl || "").replace(/\/+$/, "");
    this.authorization = String(authorization || "");
    this.traceId = String(traceId || "");
    this.fetchImpl = fetchImpl || ((url, init) => fetch(url, init));
    this.timeoutMs = timeoutMs;
  }

  static hostnameOf(url) {
    try {
      return new URL(url).hostname;
    } catch (_err) {
      return "";
    }
  }

  _url(path, params) {
    const search = new URLSearchParams();
    if (params) {
      for (const [key, value] of Object.entries(params)) {
        if (value === undefined || value === null || value === "") continue;
        search.set(key, String(value));
      }
    }
    if (this.traceId) search.set("traceId", this.traceId);
    const qs = search.toString();
    return `${this.baseUrl}${path}${qs ? `?${qs}` : ""}`;
  }

  async _request(method, path, { params, body, extraHeaders, timeoutMs } = {}) {
    const url = this._url(path, params);
    const headers = {
      Accept: "application/json, text/plain, */*",
      "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    };
    if (this.authorization) headers["Authorization"] = this.authorization;
    if (extraHeaders) Object.assign(headers, extraHeaders);

    const init = { method, headers, credentials: "include" };
    if (method !== "GET") {
      headers["Content-Type"] = "application/json;charset=UTF-8";
      init.body = JSON.stringify(body || {});
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs || this.timeoutMs);
    let response;
    try {
      response = await this.fetchImpl(url, { ...init, signal: controller.signal });
    } catch (err) {
      clearTimeout(timer);
      const reason = err && err.name === "AbortError" ? "请求超时" : err && err.message ? err.message : String(err);
      const error = new Error(`网络请求失败：${reason}`);
      error.network = true;
      throw error;
    }
    clearTimeout(timer);

    if (response.status === 401 || response.status === 403) {
      throw new AuthError(`登录状态无效或无权限（HTTP ${response.status}）`);
    }
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch (_err) {
      const error = new Error("接口返回的不是有效 JSON");
      error.badJson = true;
      if (!response.ok) error.httpStatus = response.status;
      throw error;
    }
    if (!response.ok) {
      const error = new Error((data && (data.message || data.msg)) || `HTTP ${response.status}`);
      error.httpStatus = response.status;
      error.data = data;
      throw error;
    }
    if (data && typeof data === "object" && AUTH_CODES.has(Number(data.code))) {
      throw new AuthError(data.message || "登录状态已失效");
    }
    return data;
  }

  async _get(path, params, { attempts = 3, extraHeaders, timeoutMs, keepEnvelope = false } = {}) {
    let lastError = null;
    for (let i = 0; i < attempts; i += 1) {
      try {
        const data = await this._request("GET", path, { params, extraHeaders, timeoutMs });
        if (data && typeof data === "object" && typeof data.code === "number" && data.code !== 1) {
          // 业务错误（例如题库不存在）：不重试
          const err = new Error(data.message || `接口返回 code=${data.code}`);
          err.apiCode = data.code;
          err.apiMessage = data.message || "";
          throw err;
        }
        if (keepEnvelope) return data;
        if (data && typeof data === "object" && "result" in data) return data.result;
        return data;
      } catch (err) {
        if (err instanceof AuthError) throw err;
        lastError = err;
        if (err.apiCode !== undefined) break;
        if (err.httpStatus && err.httpStatus >= 400 && err.httpStatus < 500 && err.httpStatus !== 429) break;
        if (i < attempts - 1) await sleep(400 * (i + 1));
      }
    }
    throw lastError || new Error("请求失败");
  }

  /** 课程下开启的题库训练列表：[{ id, state, ... }] */
  async getTrainingList(ocId) {
    const result = await this._get("/utestapi/questionTraining/list", { ocId });
    return Array.isArray(result) ? result : [];
  }

  /** 学生视角的题库训练概况：{ state, orderTotal, answeredTotal, wrongTotal, ... } */
  async getStudentTraining({ qtId, ocId }) {
    return this._get("/utestapi/questionTraining/student/training", { qtId, ocId });
  }

  /** 答题卡：{ total, list: [{ id, questionType, correct, answer }], ... } */
  async getAnswerSheet({ qtId, ocId, qtType, pn = 1, ps = 0 }) {
    const params = { qtId, ocId, qtType };
    if (pn > 1) {
      params.pn = pn;
      params.ps = ps || 30;
    }
    return this._get("/utestapi/questionTraining/student/answerSheet", params);
  }

  /** 题目列表：{ trainingQuestions: [{ id, type, title, item: [{ title }] }] } */
  async getQuestionList({ qtId, ocId, qtType, pn = 1, ps = PAGE_SIZE }) {
    return this._get("/utestapi/questionTraining/student/questionList", { qtId, ocId, qtType, pn, ps });
  }

  /** 提交一道题的答案；返回原始 JSON（code 1/2/3/0 都有业务含义，不能当成失败） */
  async submitAnswer({ qtId, qtType, index, relationId, answer }) {
    let lastError = null;
    const numericQtId = Number(qtId);
    const numericQtType = Number(qtType);
    const payload = {
      qtId: Number.isNaN(numericQtId) ? qtId : numericQtId,
      qtType: Number.isNaN(numericQtType) ? qtType : numericQtType,
      index,
      relationId,
      answer,
    };
    for (let i = 0; i < 3; i += 1) {
      try {
        return await this._request("POST", "/utestapi/questionTraining/student/answer", { body: payload });
      } catch (err) {
        if (err instanceof AuthError) throw err;
        lastError = err;
        if (err.httpStatus && err.httpStatus >= 400 && err.httpStatus < 500 && err.httpStatus !== 429) break;
        if (i < 2) await sleep(500 * (i + 1));
      }
    }
    throw lastError || new Error("提交答案请求失败");
  }

  /** 课程基本信息（courseapi）：{ id, name, ... } */
  async getCourseInfo(ocId) {
    return this._get(`/courseapi/courses/${encodeURIComponent(ocId)}`, null, {
      attempts: 1,
      extraHeaders: { version: "1" },
    });
  }
}

/* ------------------------------ 文本与格式处理 ------------------------------ */

/** 把题干 / 选项 HTML 转成干净文本（保留 <p>/<br> 换行，压缩多余空格与 &nbsp;）。 */
export function normalizeQuestionText(html) {
  return getCleanTextFromHtml(html == null ? "" : String(html))
    .replace(/\u00a0/g, " ")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** 选择题答案统一成按字母排序的字符串，如 ["C","A"] / ["AC"] → "AC"。 */
export function normalizeChoiceAnswers(answers) {
  const letters = [];
  for (const answer of answers || []) {
    const text = String(answer == null ? "" : answer).toUpperCase().replace(/[^A-Z]/g, "");
    for (const ch of text) letters.push(ch);
  }
  return [...new Set(letters)].sort().join("");
}

/** 判断题答案统一成「正确 / 错误」。 */
export function normalizeJudgeAnswer(value) {
  const text = String(value == null ? "" : value).trim().toLowerCase().replace(/\s+/g, "");
  if (["true", "t", "yes", "y", "a", "1", "正确", "对", "√", "是"].includes(text)) return "正确";
  if (["false", "f", "no", "n", "b", "0", "错误", "错", "×", "x", "否"].includes(text)) return "错误";
  return "";
}

/** 数题干里有几个空（与 userscript 一样的四类占位符，按优先级取一种）。 */
export function countFillBlanks(rawTitle) {
  const text = normalizeQuestionText(rawTitle);
  const count = (re) => (text.match(re) || []).length;
  const underscore = count(/_{2,}/g);
  if (underscore > 0) return underscore;
  const paren = count(/[(（][\s]*[)）]/g);
  if (paren > 0) return paren;
  const bracket = count(/【[\s]*】/g);
  if (bracket > 0) return bracket;
  const square = count(/\[[\s]*\]/g);
  if (square > 0) return square;
  return 1;
}

/** 填空题题干：把占位符依次替换成 {答案}，找不到占位符就追加到末尾。 */
export function renderFillStem(rawTitle, answers) {
  let stem = normalizeQuestionText(rawTitle);
  const list = (answers || []).map((answer) => normalizeQuestionText(answer) || String(answer == null ? "" : answer));
  const patterns = [/_{2,}/, /[(（][\s]*[)）]/, /【[\s]*】/, /\[[\s]*\]/];
  for (let i = 0; i < list.length; i += 1) {
    const token = `{${list[i]}}`;
    let replaced = false;
    for (const pattern of patterns) {
      if (pattern.test(stem)) {
        stem = stem.replace(pattern, () => token);
        replaced = true;
        break;
      }
    }
    if (!replaced) {
      stem += i === 0 ? ` ${token}` : `，${token}`;
    }
  }
  return stem;
}

/** 生成「完整 JSON」中的一条题库训练记录（字段顺序与课件导出保持一致）。 */
export function buildQuestionBankCompleteEntry({ courseName, qtId, qtType, q, answerResult, answers }) {
  const data = q || {};
  const typeCode = Number(data.type);
  const questionType = QB_TYPE_MAP[typeCode] || "未知题型";
  const titleHtml = data.title == null ? "" : String(data.title);
  const optionsRaw = Array.isArray(data.item)
    ? data.item.map((opt) => (opt && opt.title !== undefined && opt.title !== null ? String(opt.title) : ""))
    : [];
  const list = Array.isArray(answers) ? answers.map((answer) => String(answer == null ? "" : answer)) : [];
  const stem = questionType === "填空题" ? renderFillStem(titleHtml, list) : normalizeQuestionText(titleHtml);
  const numericQtId = Number(qtId);
  const parentId = qtId == null || qtId === "" ? null : Number.isNaN(numericQtId) ? qtId : numericQtId;

  const entry = {
    题型: questionType,
    题干: stem,
    解析: "",
    课程名称: courseName,
    章节名称: "题库训练",
    单元名称: String(qtType) === "2" ? "错题练习" : "顺序练习",
    题目ID: data.id == null ? null : data.id,
    ParentID: parentId,
    原始题型码: data.type == null ? null : data.type,
    原始题干HTML: titleHtml,
    原始选项HTML: optionsRaw,
    原始答案数据: answerResult == null ? null : answerResult,
  };

  if (questionType === "选择题") {
    entry["选项"] = optionsRaw.map((opt) => normalizeQuestionText(opt));
    entry["答案"] = normalizeChoiceAnswers(list);
  } else if (questionType === "判断题") {
    entry["答案"] = normalizeJudgeAnswer(list[0]);
  } else if (questionType === "问答题") {
    entry["答案"] = list.map((answer) => normalizeQuestionText(answer)).filter(Boolean).join("\n");
  } else if (questionType === "未知题型") {
    entry["答案"] = "未知题型答案: " + list.join(" | ");
  }
  return entry;
}

/* ------------------------------ 占位答案与解析 ------------------------------ */

/** 每道题的候选占位答案（与 userscript 一致）：拿到 correctAnswer 就停。 */
export function answerCandidates(q) {
  const type = Number(q && q.type);
  if (type === 1 || type === 2) return [["A"], ["B"]];
  if (type === 3) {
    const blanks = countFillBlanks(q.title || "");
    return [new Array(blanks).fill("A"), ["A"], new Array(blanks).fill("1")];
  }
  if (type === 4) return [["true"], ["false"], ["A"], ["B"]];
  if (type === 5) return [["A"], ["略"]];
  return [];
}

function extractCorrectAnswer(resp, q) {
  const result = resp && resp.result;
  if (!result || typeof result !== "object") return [];
  let list = Array.isArray(result.correctAnswer)
    ? result.correctAnswer.map((answer) => String(answer == null ? "" : answer)).filter((answer) => answer !== "")
    : [];
  if (!list.length && Array.isArray(result.correctChoiceIds)) {
    const items = Array.isArray(q && q.item) ? q.item : [];
    list = result.correctChoiceIds
      .map((id) => {
        const idx = items.findIndex((opt) => opt && String(opt.choiceId ?? opt.id ?? opt.choiceid) === String(id));
        if (idx >= 0) return String.fromCharCode(65 + idx);
        return String(id);
      })
      .filter((answer) => answer !== "");
  }
  return list;
}

/* ------------------------------ 查询辅助 ------------------------------ */

/** 根据 LMS 课程 ID 找到这门课的题库训练（优先选已开启 state=1 的）。 */
export async function resolveQuestionTraining(client, ocId) {
  let list;
  try {
    list = await client.getTrainingList(ocId);
  } catch (err) {
    if (err instanceof AuthError) throw err;
    if (err && err.apiCode !== undefined) throw new Error("查询题库训练失败，请稍后重试。");
    throw new Error("查询题库训练失败，请检查网络后重试。");
  }
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error("这门课程没有开启题库训练。");
  }
  const enabled = list.find((item) => item && Number(item.state) === 1);
  const chosen = enabled || list[0];
  if (!chosen || chosen.id == null) {
    throw new Error("这门课程没有开启题库训练。");
  }
  return {
    qtId: String(chosen.id),
    state: chosen.state == null ? null : Number(chosen.state),
    raw: chosen,
  };
}

async function fetchCourseName(client, ocId) {
  try {
    const info = await client.getCourseInfo(ocId);
    const name = info && (info.name || (info.result && info.result.name) || (info.data && info.data.name));
    if (name) return String(name).trim();
  } catch (_err) {
    /* 拿不到课程名不影响导出 */
  }
  return "";
}

/* ------------------------------ 主导出流程 ------------------------------ */

/**
 * 导出某个题库训练（qtType=1 顺序练习）的全部题目，生成完整版与刷题版两份 JSON 文本。
 *
 * @param {QuestionBankClient} client
 * @param {object} options
 * @param {string} options.qtId 题库 ID
 * @param {string} options.ocId LMS 课程 ID
 * @param {string} [options.qtType="1"] 1 顺序练习 / 2 错题练习
 * @param {string} [options.courseName] 已知课程名（不传会去 courseapi 查）
 * @param {Record<string, string[]>} [options.cachedAnswers] 上次已取得的答案（题目ID → 答案数组）
 * @param {(answers: Record<string, string[]>) => void} [options.onCheckpoint] 进度保存回调
 * @param {number} [options.limit=0] 仅取前 N 题（测试用，0 表示全部）
 * @param {number} [options.answerDelayMs] 每题间隔毫秒（测试可设 0）
 */
export async function exportQuestionBank(
  client,
  {
    qtId,
    ocId,
    qtType = "1",
    courseName = "",
    cachedAnswers = {},
    onProgress,
    onCheckpoint,
    limit = 0,
    answerDelayMs = ANSWER_DELAY_MS,
  } = {}
) {
  const emit = (info) => {
    if (typeof onProgress === "function") {
      try {
        onProgress(info);
      } catch (_err) {
        /* 进度回调出错不影响导出 */
      }
    }
  };
  const checkpoint = (answers) => {
    if (typeof onCheckpoint === "function") {
      try {
        onCheckpoint(answers);
      } catch (_err) {
        /* 缓存回调出错不影响导出 */
      }
    }
  };

  const qt = String(qtId || "").trim();
  const oc = String(ocId || "").trim();
  const type = String(qtType || "1");
  if (!qt || !oc) {
    throw new Error("缺少题库 ID 或课程 ID，无法导出题库训练。");
  }

  emit({ phase: "training" });
  let trainingInfo;
  try {
    trainingInfo = await client.getStudentTraining({ qtId: qt, ocId: oc });
  } catch (err) {
    if (err instanceof AuthError) throw err;
    throw new Error("读取题库训练信息失败，请检查网络后重试。");
  }
  if (!trainingInfo || Number(trainingInfo.state) !== 1) {
    throw new Error("这门课程的题库训练未开启（可能已关闭或暂未开放）。");
  }

  emit({ phase: "sheet" });
  let sheet;
  try {
    sheet = await client.getAnswerSheet({ qtId: qt, ocId: oc, qtType: type });
  } catch (err) {
    if (err instanceof AuthError) throw err;
    throw new Error("读取题库答题卡失败，请检查网络后重试。");
  }
  let sheetList = sheet && Array.isArray(sheet.list) ? sheet.list.slice() : [];
  const sheetTotal = Number(sheet && (sheet.total ?? sheetList.length)) || sheetList.length;
  if (sheetList.length < sheetTotal) {
    let pn = 2;
    const ps = 30;
    while (sheetList.length < sheetTotal && pn <= 100) {
      let page = null;
      try {
        page = await client.getAnswerSheet({ qtId: qt, ocId: oc, qtType: type, pn, ps });
      } catch (err) {
        if (err instanceof AuthError) throw err;
        page = null;
      }
      const items = page && Array.isArray(page.list) ? page.list : [];
      if (!items.length) break;
      sheetList = sheetList.concat(items);
      pn += 1;
    }
  }
  const bankTotal = Math.max(sheetTotal, sheetList.length);

  // 题目列表（ps=100 一页；如果接口不接受大页，再回退到 30 一页）
  const qMap = new Map();
  const addQuestions = (list) => {
    for (const q of list || []) {
      if (q && q.id != null) qMap.set(String(q.id), q);
    }
  };
  const fetchQuestionPage = async (pn, ps) => {
    try {
      const page = await client.getQuestionList({ qtId: qt, ocId: oc, qtType: type, pn, ps });
      return page && Array.isArray(page.trainingQuestions) ? page.trainingQuestions : [];
    } catch (err) {
      if (err instanceof AuthError) throw err;
      return null;
    }
  };

  let pageSize = PAGE_SIZE;
  let pages = Math.max(1, Math.ceil(bankTotal / pageSize));
  emit({ phase: "questions", page: 1, pages, collected: 0 });
  let firstPage = await fetchQuestionPage(1, pageSize);
  if (firstPage === null) {
    throw new Error("读取题库题目列表失败，请检查网络后重试。");
  }
  if (firstPage.length === 0 && bankTotal > 0) {
    pageSize = 30;
    pages = Math.max(1, Math.ceil(bankTotal / pageSize));
    firstPage = await fetchQuestionPage(1, pageSize);
    if (firstPage === null) {
      throw new Error("读取题库题目列表失败，请检查网络后重试。");
    }
  }
  addQuestions(firstPage);
  for (let pn = 2; pn <= pages; pn += 1) {
    emit({ phase: "questions", page: pn, pages, collected: qMap.size });
    const list = await fetchQuestionPage(pn, pageSize);
    if (list === null) continue;
    if (list.length === 0) break;
    addQuestions(list);
    if (qMap.size >= bankTotal) break;
  }

  let resolvedName = String(courseName || "").trim();
  if (!resolvedName) resolvedName = await fetchCourseName(client, oc);
  if (!resolvedName) resolvedName = `题库_${qt}`;
  const sanitized = sanitizeFilename(resolvedName);

  // 逐题取答案（先复用缓存，未命中的再提交占位答案）
  const answers = {};
  for (const [key, value] of Object.entries(cachedAnswers || {})) {
    if (Array.isArray(value) && value.length) {
      answers[String(key)] = value.map((item) => String(item == null ? "" : item));
    }
  }
  const rawResults = {};
  const deletedIds = new Set();
  const maxItems = limit > 0 ? Math.min(limit, sheetList.length) : sheetList.length;

  let succeeded = 0;
  let failed = 0;
  let deletedCount = 0;
  let missingQuestionCount = 0;
  let unsupportedCount = 0;
  let resumedCount = 0;
  let consecutiveFailures = 0;
  let newSinceCheckpoint = 0;

  emit({ phase: "answer", index: 0, total: maxItems, succeeded: 0, failed: 0, resumed: 0 });

  try {
    for (let i = 0; i < maxItems; i += 1) {
      const item = sheetList[i] || {};
      const qid = String(item.id ?? item.questionId ?? item.relationId ?? "");
      const q = qid ? qMap.get(qid) : null;
      if (!q) {
        missingQuestionCount += 1;
        emit({ phase: "answer", index: i + 1, total: maxItems, succeeded, failed, resumed: resumedCount });
        continue;
      }
      const questionType = Number(q.type);
      if (!SUPPORTED_TYPES.has(questionType)) {
        unsupportedCount += 1;
        emit({ phase: "answer", index: i + 1, total: maxItems, succeeded, failed, resumed: resumedCount });
        continue;
      }
      if (Array.isArray(answers[qid]) && answers[qid].length) {
        succeeded += 1;
        resumedCount += 1;
        emit({ phase: "answer", index: i + 1, total: maxItems, succeeded, failed, resumed: resumedCount });
        continue;
      }

      const candidates = answerCandidates(q);
      let outcome = null;
      for (const candidate of candidates) {
        let resp;
        try {
          resp = await client.submitAnswer({
            qtId: qt,
            qtType: type,
            index: i,
            relationId: q.id,
            answer: candidate,
          });
        } catch (err) {
          if (err instanceof AuthError) throw err;
          // 网络/HTTP 错误：中止本次导出，已拿到的答案已缓存
          throw new Error(
            `获取答案时网络异常：${err && err.message ? err.message : err}（已取得 ${succeeded} 题答案并缓存，再次导出会继续）。`
          );
        }
        const code = Number(resp && resp.code);
        if (code === 3) {
          outcome = { deleted: true };
          break;
        }
        if (code === 1 || code === 2) {
          const list = extractCorrectAnswer(resp, q);
          if (list.length) {
            outcome = { answer: list, raw: resp.result || { correctAnswer: list } };
            break;
          }
          outcome = null;
          continue;
        }
        // code === 0（占位答案格式不被接受）或其他业务码：换下一个占位答案
        outcome = null;
      }

      if (outcome && outcome.deleted) {
        deletedIds.add(qid);
        deletedCount += 1;
        consecutiveFailures = 0;
      } else if (outcome && outcome.answer && outcome.answer.length) {
        answers[qid] = outcome.answer;
        rawResults[qid] = outcome.raw;
        succeeded += 1;
        consecutiveFailures = 0;
        newSinceCheckpoint += 1;
        if (newSinceCheckpoint >= CHECKPOINT_EVERY) {
          newSinceCheckpoint = 0;
          checkpoint(answers);
        }
      } else {
        failed += 1;
        consecutiveFailures += 1;
        if (consecutiveFailures >= CONSECUTIVE_FAIL_LIMIT) {
          throw new Error(
            `连续 ${consecutiveFailures} 道题没能取到答案，已停止（已取得 ${succeeded} 题答案并缓存，再次导出会继续）。请稍后重试。`
          );
        }
      }

      emit({ phase: "answer", index: i + 1, total: maxItems, succeeded, failed, resumed: resumedCount });
      if (answerDelayMs > 0) {
        await sleep(answerDelayMs + Math.floor(Math.random() * 120));
      }
    }
  } catch (err) {
    checkpoint(answers);
    throw err;
  }
  checkpoint(answers);

  emit({ phase: "writing" });

  const completeEntries = [];
  const questionBankEntries = [];
  for (const item of sheetList) {
    const qid = String(item.id ?? item.questionId ?? item.relationId ?? "");
    const q = qMap.get(qid);
    if (!q || deletedIds.has(qid)) continue;
    const list = answers[qid];
    if (!Array.isArray(list) || !list.length) continue;
    const answerResult = rawResults[qid] || { correctAnswer: list.slice() };
    const entry = buildQuestionBankCompleteEntry({
      courseName: resolvedName,
      qtId: qt,
      qtType: type,
      q,
      answerResult,
      answers: list,
    });
    completeEntries.push(entry);
    const bankEntry = toQuestionBankEntry(entry);
    if (bankEntry !== null) questionBankEntries.push(bankEntry);
  }

  const unprocessedCount = Math.max(0, sheetList.length - maxItems);
  const pendingCount = failed + missingQuestionCount + unprocessedCount;
  const completeText = JSON.stringify(completeEntries, null, 2);
  const shuatiText = JSON.stringify(questionBankEntries, null, 2);
  const outputFolder = `ulearning_questionbank_exports/questionbank_${oc}_${qt}_${sanitized}`;

  let emptyReason = "";
  if (completeEntries.length === 0) {
    if (sheetList.length === 0) {
      emptyReason = "这个题库里没有题目（题库为空）。";
    } else if (failed > 0) {
      emptyReason = `有 ${failed} 道题没能取到答案（可能是网络问题），请稍后重新导出，会从断点继续。`;
    } else if (deletedCount + missingQuestionCount + unsupportedCount > 0) {
      emptyReason = "这个题库里的题目暂时都无法导出（可能已被删除或题型不受支持）。";
    } else {
      emptyReason = "这个题库里没有可导出的题目。";
    }
  }

  const encoder = new TextEncoder();
  return {
    mode: "questionbank",
    courseId: oc,
    ocId: oc,
    qtId: qt,
    qtType: type,
    baseUrl: client.baseUrl,
    courseName: resolvedName,
    sanitizedCourseName: sanitized,
    outputFolder,
    fileNameComplete: `${sanitized}_questions_complete.json`,
    fileNameShuati: `${sanitized}_questions_shuati.json`,
    completeText,
    shuatiText,
    completeBytes: encoder.encode(completeText).length,
    shuatiBytes: encoder.encode(shuatiText).length,
    questionCount: questionBankEntries.length,
    totalQuestions: completeEntries.length,
    bankTotal,
    failedCount: failed,
    missingQuestionCount,
    deletedCount,
    unsupportedCount,
    resumedCount,
    pendingCount,
    incomplete: pendingCount > 0,
    emptyReason,
    answers,
  };
}