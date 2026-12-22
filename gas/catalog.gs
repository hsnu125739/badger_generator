/**
 * 名牌產生器 — 範本與形狀裝飾目錄 GitHub 發布代理（Google Apps Script）
 *
 * 【安全設計】
 * - GitHub Fine-grained PAT 僅存在 GAS「指令碼屬性（GITHUB_TOKEN）」，不進入前端與程式碼。
 * - 鎖死只允許寫入本專案單一檔案 public/catalog.json，且會驗證結構與大小上限（2MB）。
 *
 * 【一次性 3 步驟部署】
 * 1. 前往 GitHub → Settings → Developer settings → Fine-grained tokens → Generate new token：
 *    - Repository access：Only select repositories → 選取 hsnu125739/badger_generator
 *    - Permissions → Repository permissions → Contents：Read and write
 * 2. 開啟 https://script.google.com 新增專案，貼上本檔全部程式碼：
 *    - 左側「專案設定」→「指令碼屬性」→ 新增屬性：
 *      屬性：GITHUB_TOKEN   值：步驟 1 產生的 Token
 * 3. 右上角「部署」→「新增部署作業」→ 類型選「網頁應用程式」：
 *    - 執行身分：我
 *    - 誰可以存取：所有人
 *    - 部署完成後複製「網頁應用程式網址」，填入 src/utils/catalog.ts 的 CATALOG_PUBLISH_URL（或貼入管理模式設定）。
 */

var GITHUB_OWNER = 'hsnu125739';
var GITHUB_REPO = 'badger_generator';
var GITHUB_BRANCH = 'main';
var TARGET_PATH = 'public/catalog.json';
var MAX_PAYLOAD_BYTES = 2 * 1024 * 1024; // 2 MB

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isPositiveFiniteNumber(value) {
  return typeof value === 'number' && isFinite(value) && value > 0;
}

function validateCatalogStructure(data) {
  if (!data || typeof data !== 'object' || data.version !== 1) {
    return 'JSON 結構無效（必須含 version:1、templates、shapeDecos）';
  }
  if (!Array.isArray(data.templates) || !Array.isArray(data.shapeDecos)) {
    return 'JSON 結構無效（必須含 version:1、templates、shapeDecos）';
  }
  for (var i = 0; i < data.templates.length; i++) {
    var tpl = data.templates[i];
    if (!tpl || typeof tpl !== 'object') {
      return 'templates[' + i + '] 必須為物件';
    }
    if (!isNonEmptyString(tpl.id) || !isNonEmptyString(tpl.label)) {
      return 'templates[' + i + '] 缺少非空 id 或 label';
    }
    var cfg = tpl.badgeConfig;
    if (
      !cfg ||
      typeof cfg !== 'object' ||
      !isPositiveFiniteNumber(cfg.width) ||
      !isPositiveFiniteNumber(cfg.height) ||
      !Array.isArray(cfg.elements)
    ) {
      return 'templates[' + i + '].badgeConfig 必須含正數 width、height 與 elements 陣列';
    }
  }
  for (var j = 0; j < data.shapeDecos.length; j++) {
    var deco = data.shapeDecos[j];
    if (!deco || typeof deco !== 'object') {
      return 'shapeDecos[' + j + '] 必須為物件';
    }
    if (!isNonEmptyString(deco.id) || !isNonEmptyString(deco.label)) {
      return 'shapeDecos[' + j + '] 缺少非空 id 或 label';
    }
    if (
      !isPositiveFiniteNumber(deco.baseWidth) ||
      !isPositiveFiniteNumber(deco.baseHeight) ||
      !Array.isArray(deco.elements)
    ) {
      return 'shapeDecos[' + j + '] 必須含正數 baseWidth、baseHeight 與 elements 陣列';
    }
  }
  return null;
}

function buildGithubHeaders(token) {
  return {
    Authorization: 'Bearer ' + token,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

function buildContentsUrl() {
  return (
    'https://api.github.com/repos/' +
    GITHUB_OWNER +
    '/' +
    GITHUB_REPO +
    '/contents/' +
    TARGET_PATH
  );
}

function decodeGithubBase64Utf8(content) {
  var normalized = String(content).replace(/\s+/g, '');
  var bytes = Utilities.base64Decode(normalized);
  return Utilities.newBlob(bytes).getDataAsString('UTF-8');
}

function fetchRemoteCatalogMeta(apiUrl, headers, needContent) {
  var getRes = UrlFetchApp.fetch(apiUrl + '?ref=' + GITHUB_BRANCH, {
    method: 'get',
    headers: headers,
    muteHttpExceptions: true,
  });
  var getCode = getRes.getResponseCode();
  var getBody = safeParseJson(getRes.getContentText());

  if (getCode === 200) {
    if (!getBody || !getBody.sha) {
      return { ok: false, error: '無法取得現有 catalog.json 的 sha（回應格式異常）' };
    }
    if (!needContent) {
      return { ok: true, sha: getBody.sha, text: null };
    }
    if (typeof getBody.content !== 'string') {
      return { ok: false, error: '無法取得現有 catalog.json 的內容（回應格式異常）' };
    }
    return { ok: true, sha: getBody.sha, text: decodeGithubBase64Utf8(getBody.content) };
  }

  if (getCode === 404) {
    return { ok: true, sha: null, text: null };
  }

  if (getCode === 403 && isTooLargeError(getBody)) {
    var slashIdx = TARGET_PATH.lastIndexOf('/');
    var parentDir = slashIdx >= 0 ? TARGET_PATH.slice(0, slashIdx) : '';
    var dirUrl =
      'https://api.github.com/repos/' +
      GITHUB_OWNER +
      '/' +
      GITHUB_REPO +
      '/contents' +
      (parentDir ? '/' + parentDir : '') +
      '?ref=' +
      GITHUB_BRANCH;
    var dirRes = UrlFetchApp.fetch(dirUrl, {
      method: 'get',
      headers: headers,
      muteHttpExceptions: true,
    });
    var dirCode = dirRes.getResponseCode();
    var dirBody = safeParseJson(dirRes.getContentText());
    if (dirCode !== 200 || !Array.isArray(dirBody)) {
      return {
        ok: false,
        error:
          'GitHub 目錄列舉失敗 (' +
          dirCode +
          ')：' +
          (dirBody && dirBody.message ? dirBody.message : '無法取得超過 1MB 檔案的 sha'),
      };
    }
    var sha = null;
    for (var i = 0; i < dirBody.length; i++) {
      if (dirBody[i] && dirBody[i].path === TARGET_PATH && dirBody[i].sha) {
        sha = dirBody[i].sha;
        break;
      }
    }
    if (!sha) {
      return { ok: false, error: '父目錄中找不到 ' + TARGET_PATH + ' 的 sha' };
    }
    if (!needContent) {
      return { ok: true, sha: sha, text: null };
    }
    var blobUrl =
      'https://api.github.com/repos/' +
      GITHUB_OWNER +
      '/' +
      GITHUB_REPO +
      '/git/blobs/' +
      sha;
    var blobRes = UrlFetchApp.fetch(blobUrl, {
      method: 'get',
      headers: headers,
      muteHttpExceptions: true,
    });
    var blobCode = blobRes.getResponseCode();
    var blobBody = safeParseJson(blobRes.getContentText());
    if (blobCode !== 200 || !blobBody || typeof blobBody.content !== 'string') {
      return {
        ok: false,
        error:
          '讀取大型 catalog.json blob 失敗 (' +
          blobCode +
          ')：' +
          (blobBody && blobBody.message ? blobBody.message : '伺服器回應格式異常'),
      };
    }
    return { ok: true, sha: sha, text: decodeGithubBase64Utf8(blobBody.content) };
  }

  return {
    ok: false,
    error:
      '讀取線上 catalog.json 失敗 (' +
      getCode +
      ')：' +
      (getBody && getBody.message ? getBody.message : '伺服器回應非 JSON'),
  };
}

function doGet(e) {
  try {
    var token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
    if (!token) {
      return jsonResponse({ ok: false, error: 'GAS 尚未設定指令碼屬性 GITHUB_TOKEN' });
    }
    var meta = fetchRemoteCatalogMeta(buildContentsUrl(), buildGithubHeaders(token), true);
    if (!meta.ok) {
      return jsonResponse({ ok: false, error: meta.error });
    }
    if (meta.sha === null) {
      return jsonResponse({ ok: true, sha: null, catalog: null });
    }
    var parsed = safeParseJson(meta.text);
    if (!parsed) {
      return jsonResponse({ ok: false, error: '線上 catalog.json 內容無法解析為 JSON' });
    }
    return jsonResponse({ ok: true, sha: meta.sha, catalog: parsed });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function safeParseJson(text) {
  try {
    return JSON.parse(text);
  } catch (e) {
    return null;
  }
}

function isTooLargeError(body) {
  if (!body) return false;
  if (Array.isArray(body.errors)) {
    for (var i = 0; i < body.errors.length; i++) {
      if (body.errors[i] && body.errors[i].code === 'too_large') return true;
    }
  }
  return typeof body.message === 'string' && body.message.toLowerCase().indexOf('too large') !== -1;
}

function doPost(e) {
  // 在取得鎖之前先完成參數驗證、位元組檢查與 Base64 編碼，縮短鎖持有時間
  var token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
  if (!token) {
    return jsonResponse({ ok: false, error: 'GAS 尚未設定指令碼屬性 GITHUB_TOKEN' });
  }
  var raw = e && e.postData && e.postData.contents ? String(e.postData.contents) : '';
  if (!raw) {
    return jsonResponse({ ok: false, error: '內容為空' });
  }

  var parsed = safeParseJson(raw);
  var validationError = validateCatalogStructure(parsed);
  if (validationError) {
    return jsonResponse({ ok: false, error: validationError });
  }

  var hasBaseSha = Object.prototype.hasOwnProperty.call(parsed, 'baseSha');
  var baseSha = hasBaseSha ? parsed.baseSha : undefined;
  if (hasBaseSha && baseSha !== null && typeof baseSha !== 'string') {
    return jsonResponse({ ok: false, error: 'baseSha 必須為字串或 null' });
  }

  // 僅白名單寫入固定欄位，避免夾帶多餘資料
  var cleanJson = JSON.stringify(
    {
      version: 1,
      templates: parsed.templates,
      shapeDecos: parsed.shapeDecos,
    },
    null,
    2,
  );
  var cleanBytes = Utilities.newBlob(cleanJson, 'application/json', 'catalog.json').getBytes();
  if (cleanBytes.length > MAX_PAYLOAD_BYTES) {
    return jsonResponse({
      ok: false,
      error:
        '內容超過 2MB 大小上限（UTF-8 約 ' +
        (cleanBytes.length / (1024 * 1024)).toFixed(2) +
        ' MB）',
    });
  }
  var encodedContent = Utilities.base64Encode(cleanBytes);

  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    try {
      lock.waitLock(15000);
      locked = true;
    } catch (lockErr) {
      return jsonResponse({ ok: false, error: '目前有其他發布作業進行中，請稍後再試' });
    }

    var apiUrl = buildContentsUrl();
    var headers = buildGithubHeaders(token);

    // 讀取現有檔案 sha（僅 404 視為新檔；超過 1MB 觸發 403 too_large 時改由父目錄列舉取得 sha）
    var meta = fetchRemoteCatalogMeta(apiUrl, headers, false);
    if (!meta.ok) {
      return jsonResponse({ ok: false, error: meta.error });
    }
    var remoteSha = meta.sha;

    // 樂觀鎖比對：若客戶端帶有 baseSha 且與線上目前版本不符，拒絕覆蓋他人變更
    if (baseSha !== undefined && remoteSha !== null && baseSha !== remoteSha) {
      return jsonResponse({
        ok: false,
        conflict: true,
        remoteSha: remoteSha,
        error: '線上目錄已被其他人更新，請先點「還原線上版」載入最新版本後再重新套用修改',
      });
    }

    var payload = {
      message: '透過管理模式更新 public/catalog.json',
      branch: GITHUB_BRANCH,
      content: encodedContent,
    };
    if (remoteSha) payload.sha = remoteSha;

    var putRes = UrlFetchApp.fetch(apiUrl, {
      method: 'put',
      contentType: 'application/json',
      headers: headers,
      payload: JSON.stringify(payload),
      muteHttpExceptions: true,
    });
    var code = putRes.getResponseCode();
    var body = safeParseJson(putRes.getContentText());
    if (code === 409) {
      return jsonResponse({
        ok: false,
        conflict: true,
        error: '發布衝突 (409)：線上 catalog.json 剛被其他變更更新，請先還原線上版確認後再發布。',
      });
    }
    if (code !== 200 && code !== 201) {
      return jsonResponse({
        ok: false,
        error:
          'GitHub API 失敗 (' +
          code +
          ')：' +
          (body && body.message ? body.message : '伺服器回應非 JSON 或未知錯誤'),
      });
    }

    return jsonResponse({
      ok: true,
      sha: body && body.content && body.content.sha ? body.content.sha : null,
      commitSha: body && body.commit && body.commit.sha ? body.commit.sha : '',
      commitUrl: body && body.commit && body.commit.html_url ? body.commit.html_url : '',
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    if (locked) lock.releaseLock();
  }
}
