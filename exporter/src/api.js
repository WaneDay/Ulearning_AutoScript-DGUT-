// 优学院接口客户端：自动兼容原项目里出现过的几套接口路径。
// - 东莞理工学院（ua.dgut.edu.cn）优先走 /uaapi/... 的 GET 接口（与原仓库 userscript 一致）
// - 其他优学院站点（ua.ulearning.cn）优先走 /api/v2/... 的 POST 接口，再回退旧版路径
// 某个接口一旦尝试成功，后续请求会记住该路径，失败时再自动换下一个。

export class AuthError extends Error {
  constructor(message) {
    super(message);
    this.name = "AuthError";
  }
}

const DIRECTORY_GET_USERS = ({ courseId, classId }) =>
  `/uaapi/course/stu/${encodeURIComponent(courseId)}/directory?classId=${encodeURIComponent(classId)}`;
const DIRECTORY_GET_PLAIN = ({ courseId, classId }) =>
  `/uaapi/course/${encodeURIComponent(courseId)}/directory?classId=${encodeURIComponent(classId)}`;
const CHAPTER_GET = ({ nodeId }) => `/uaapi/wholepage/chapter/stu/${encodeURIComponent(nodeId)}`;
const ANSWER_GET = ({ questionId, parentId }) =>
  `/uaapi/questionAnswer/${encodeURIComponent(questionId)}?parentId=${encodeURIComponent(parentId)}`;

const ENDPOINT_SETS = {
  course_directory: {
    dgut: [
      { method: "GET", path: DIRECTORY_GET_USERS },
      { method: "POST", path: "/api/v2/learnCourse/courseDirectory" },
      { method: "GET", path: DIRECTORY_GET_PLAIN },
      { method: "POST", path: "/learnCourse/courseDirectory" },
    ],
    default: [
      { method: "POST", path: "/api/v2/learnCourse/courseDirectory" },
      { method: "POST", path: "/learnCourse/courseDirectory" },
      { method: "GET", path: DIRECTORY_GET_USERS },
      { method: "GET", path: DIRECTORY_GET_PLAIN },
    ],
  },
  chapter_content: {
    dgut: [
      { method: "GET", path: CHAPTER_GET },
      { method: "POST", path: "/api/v2/learnCourse/getWholeChapterPageContent" },
      { method: "POST", path: "/learnCourse/getWholeChapterPageContent" },
    ],
    default: [
      { method: "POST", path: "/api/v2/learnCourse/getWholeChapterPageContent" },
      { method: "POST", path: "/learnCourse/getWholeChapterPageContent" },
      { method: "GET", path: CHAPTER_GET },
    ],
  },
  question_answer: {
    dgut: [
      { method: "GET", path: ANSWER_GET },
      { method: "POST", path: "/api/v2/learnQuestion/getQuestionAnswer" },
      { method: "POST", path: "/learnQuestion/getQuestionAnswer" },
    ],
    default: [
      { method: "POST", path: "/api/v2/learnQuestion/getQuestionAnswer" },
      { method: "POST", path: "/learnQuestion/getQuestionAnswer" },
      { method: "GET", path: ANSWER_GET },
    ],
  },
};

/**
 * 统一接口返回格式：
 * - { success: true/false, data, message }
 * - { code: 200, data, message }
 * - 直接返回数据对象
 */
export function unwrapResponse(resp) {
  if (!resp || typeof resp !== "object") {
    return { ok: false, data: null, message: "接口返回为空" };
  }
  if (typeof resp.success === "boolean") {
    return { ok: resp.success, data: resp.data === undefined ? null : resp.data, message: resp.message || "" };
  }
  if (typeof resp.code === "number") {
    return {
      ok: resp.code === 200,
      data: resp.data === undefined ? null : resp.data,
      message: resp.message || resp.msg || "",
    };
  }
  if ("data" in resp) {
    return { ok: true, data: resp.data, message: "" };
  }
  return { ok: true, data: resp, message: "" };
}

export class UlearningClient {
  constructor({ baseUrl, host, authorization = "", uaAuthorization = "", fetchImpl = null, timeoutMs = 30000 }) {
    this.baseUrl = String(baseUrl || "").replace(/\/+$/, "");
    const hostname = host || UlearningClient.hostnameOf(this.baseUrl);
    this.env = UlearningClient.isDgutHost(hostname) ? "dgut" : "default";
    this.authorization = authorization || "";
    this.uaAuthorization = uaAuthorization || authorization || "";
    this.fetchImpl = fetchImpl || ((url, init) => fetch(url, init));
    this.timeoutMs = timeoutMs;
    this._preferred = {};
  }

  static hostnameOf(url) {
    try {
      return new URL(url).hostname;
    } catch (_err) {
      return "";
    }
  }

  static isDgutHost(hostname) {
    return /(^|\.)dgut\.edu\.cn$/i.test(hostname || "");
  }

  _headers() {
    const headers = {
      Accept: "application/json, text/plain, */*",
      "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    };
    if (this.authorization) {
      headers["Authorization"] = this.authorization;
    }
    if (this.uaAuthorization) {
      headers["ua-authorization"] = this.uaAuthorization;
    }
    return headers;
  }

  async _fetchJson(descriptor, payload) {
    const path = typeof descriptor.path === "function" ? descriptor.path(payload || {}) : descriptor.path;
    const url = `${this.baseUrl}${path}`;
    const method = descriptor.method || "POST";
    const headers = this._headers();
    const init = { method, headers, credentials: "include" };
    if (method === "GET") {
      delete headers["Content-Type"];
    } else {
      headers["Content-Type"] = "application/json;charset=UTF-8";
      init.body = JSON.stringify(payload || {});
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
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
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.httpStatus = response.status;
      throw error;
    }
    const text = await response.text();
    try {
      return JSON.parse(text);
    } catch (_err) {
      const error = new Error("接口返回的不是有效 JSON");
      error.badJson = true;
      throw error;
    }
  }

  async _call(key, payload, { allowNull = false } = {}) {
    const variants = ENDPOINT_SETS[key][this.env] || [];
    const preferred = this._preferred[key];
    const ordered = preferred ? [preferred, ...variants.filter((item) => item !== preferred)] : variants;
    let lastError = null;

    for (const descriptor of ordered) {
      try {
        const raw = await this._fetchJson(descriptor, payload);
        const result = unwrapResponse(raw);
        if (!result.ok) {
          lastError = new Error(result.message || "接口返回失败");
          continue;
        }
        if (!allowNull && (result.data === null || result.data === undefined || result.data === false)) {
          lastError = new Error("接口返回空数据");
          continue;
        }
        this._preferred[key] = descriptor;
        return result.data;
      } catch (err) {
        if (err instanceof AuthError) {
          throw err;
        }
        lastError = err;
      }
    }
    throw lastError || new Error(`未找到可用的接口：${key}`);
  }

  getCourseDirectory(courseId, classId) {
    return this._call("course_directory", { courseId, classId });
  }

  getWholeChapterPageContent(nodeId) {
    return this._call("chapter_content", { nodeId });
  }

  getQuestionAnswer(questionId, parentId) {
    return this._call("question_answer", { questionId, parentId }, { allowNull: true });
  }
}