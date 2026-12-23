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

function validateTemplateItem(tpl, pathLabel) {
  if (!tpl || typeof tpl !== 'object') {
    return pathLabel + ' 必須為物件';
  }
  if (!isNonEmptyString(tpl.id) || !isNonEmptyString(tpl.label)) {
    return pathLabel + ' 缺少非空 id 或 label';
  }
  var cfg = tpl.badgeConfig;
  if (
    !cfg ||
    typeof cfg !== 'object' ||
    !isPositiveFiniteNumber(cfg.width) ||
    !isPositiveFiniteNumber(cfg.height) ||
    !Array.isArray(cfg.elements)
  ) {
    return pathLabel + '.badgeConfig 必須含正數 width、height 與 elements 陣列';
  }
  return null;
}

function validateDecoItem(deco, pathLabel) {
  if (!deco || typeof deco !== 'object') {
    return pathLabel + ' 必須為物件';
  }
  if (!isNonEmptyString(deco.id) || !isNonEmptyString(deco.label)) {
    return pathLabel + ' 缺少非空 id 或 label';
  }
  if (
    !isPositiveFiniteNumber(deco.baseWidth) ||
    !isPositiveFiniteNumber(deco.baseHeight) ||
    !Array.isArray(deco.elements)
  ) {
    return pathLabel + ' 必須含正數 baseWidth、baseHeight 與 elements 陣列';
  }
  return null;
}

function validateCatalogStructure(data) {
  if (!data || typeof data !== 'object' || data.version !== 1) {
    return 'JSON 結構無效（必須含 version:1、templates、shapeDecos）';
  }
  if (!Array.isArray(data.templates) || !Array.isArray(data.shapeDecos)) {
    return 'JSON 結構無效（必須含 version:1、templates、shapeDecos）';
  }
  for (var i = 0; i < data.templates.length; i++) {
    var tplErr = validateTemplateItem(data.templates[i], 'templates[' + i + ']');
    if (tplErr) return tplErr;
  }
  for (var j = 0; j < data.shapeDecos.length; j++) {
    var decoErr = validateDecoItem(data.shapeDecos[j], 'shapeDecos[' + j + ']');
    if (decoErr) return decoErr;
  }
  return null;
}

function validateStringArray(arr, fieldName) {
  if (!Array.isArray(arr)) return fieldName + ' 必須為陣列';
  for (var i = 0; i < arr.length; i++) {
    if (!isNonEmptyString(arr[i])) return fieldName + '[' + i + '] 必須為非空字串';
  }
  return null;
}

function validatePatchPayload(patch) {
  if (!patch || typeof patch !== 'object') {
    return 'patch 必須為物件';
  }
  if (
    !Array.isArray(patch.addTemplates) ||
    !Array.isArray(patch.updateTemplates) ||
    !Array.isArray(patch.addDecos) ||
    !Array.isArray(patch.updateDecos)
  ) {
    return 'patch 缺少必要的模板或裝飾變更陣列';
  }
  var err =
    validateStringArray(patch.deleteTemplateIds, 'patch.deleteTemplateIds') ||
    validateStringArray(patch.deleteDecoIds, 'patch.deleteDecoIds');
  if (err) return err;
  if (patch.templateOrder !== undefined) {
    err = validateStringArray(patch.templateOrder, 'patch.templateOrder');
    if (err) return err;
  }
  if (patch.decoOrder !== undefined) {
    err = validateStringArray(patch.decoOrder, 'patch.decoOrder');
    if (err) return err;
  }
  for (var i = 0; i < patch.addTemplates.length; i++) {
    err = validateTemplateItem(patch.addTemplates[i], 'patch.addTemplates[' + i + ']');
    if (err) return err;
  }
  for (var j = 0; j < patch.updateTemplates.length; j++) {
    err = validateTemplateItem(patch.updateTemplates[j], 'patch.updateTemplates[' + j + ']');
    if (err) return err;
  }
  for (var k = 0; k < patch.addDecos.length; k++) {
    err = validateDecoItem(patch.addDecos[k], 'patch.addDecos[' + k + ']');
    if (err) return err;
  }
  for (var m = 0; m < patch.updateDecos.length; m++) {
    err = validateDecoItem(patch.updateDecos[m], 'patch.updateDecos[' + m + ']');
    if (err) return err;
  }
  return null;
}

function applyListPatchOnServer(remoteList, addItems, updateItems, deleteIds, order, recreatedLabels) {
  var deleteMap = {};
  for (var d = 0; d < deleteIds.length; d++) {
    deleteMap[deleteIds[d]] = true;
  }
  var next = [];
  for (var i = 0; i < remoteList.length; i++) {
    if (!deleteMap[remoteList[i].id]) {
      next.push(remoteList[i]);
    }
  }
  // 規則 1（保留編輯）：遠端已被刪除時重新建立並記錄名稱
  for (var u = 0; u < updateItems.length; u++) {
    var upd = updateItems[u];
    var foundIdx = -1;
    for (var j = 0; j < next.length; j++) {
      if (next[j].id === upd.id) {
        foundIdx = j;
        break;
      }
    }
    if (foundIdx >= 0) {
      next[foundIdx] = upd;
    } else {
      next.push(upd);
      recreatedLabels.push(upd.label);
    }
  }
  for (var a = 0; a < addItems.length; a++) {
    var addItem = addItems[a];
    var existIdx = -1;
    for (var n = 0; n < next.length; n++) {
      if (next[n].id === addItem.id) {
        existIdx = n;
        break;
      }
    }
    if (existIdx >= 0) {
      next[existIdx] = addItem;
    } else {
      next.push(addItem);
    }
  }
  if (Array.isArray(order) && order.length > 0) {
    var byId = {};
    for (var b = 0; b < next.length; b++) {
      byId[next[b].id] = next[b];
    }
    var ordered = [];
    var seen = {};
    for (var o = 0; o < order.length; o++) {
      var oid = order[o];
      if (Object.prototype.hasOwnProperty.call(byId, oid) && !seen[oid]) {
        ordered.push(byId[oid]);
        seen[oid] = true;
      }
    }
    // 遠端新增而未出現在 order 中的項目自動附在後方，絕不遺失
    for (var r = 0; r < next.length; r++) {
      if (!seen[next[r].id]) {
        ordered.push(next[r]);
      }
    }
    next = ordered;
  }
  return next;
}

function applyCatalogPatchOnServer(remote, patch) {
  var recreatedLabels = [];
  var templates = applyListPatchOnServer(
    remote.templates || [],
    patch.addTemplates,
    patch.updateTemplates,
    patch.deleteTemplateIds,
    patch.templateOrder,
    recreatedLabels,
  );
  var shapeDecos = applyListPatchOnServer(
    remote.shapeDecos || [],
    patch.addDecos,
    patch.updateDecos,
    patch.deleteDecoIds,
    patch.decoOrder,
    recreatedLabels,
  );
  return {
    catalog: {
      version: 1,
      templates: templates,
      shapeDecos: shapeDecos,
    },
    recreatedLabels: recreatedLabels,
  };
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

function encodeCatalogAndCheckSize(catalogObj) {
  var cleanJson = JSON.stringify(
    {
      version: 1,
      templates: catalogObj.templates,
      shapeDecos: catalogObj.shapeDecos,
    },
    null,
    2,
  );
  var cleanBytes = Utilities.newBlob(cleanJson, 'application/json', 'catalog.json').getBytes();
  if (cleanBytes.length > MAX_PAYLOAD_BYTES) {
    return {
      ok: false,
      error:
        '內容超過 2MB 大小上限（UTF-8 約 ' +
        (cleanBytes.length / (1024 * 1024)).toFixed(2) +
        ' MB）',
    };
  }
  return {
    ok: true,
    encodedContent: Utilities.base64Encode(cleanBytes),
  };
}

function doPost(e) {
  // 在取得鎖之前先完成參數與結構驗證，縮短鎖持有時間
  var token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
  if (!token) {
    return jsonResponse({ ok: false, error: 'GAS 尚未設定指令碼屬性 GITHUB_TOKEN' });
  }
  var raw = e && e.postData && e.postData.contents ? String(e.postData.contents) : '';
  if (!raw) {
    return jsonResponse({ ok: false, error: '內容為空' });
  }

  var parsed = safeParseJson(raw);
  if (!parsed || typeof parsed !== 'object') {
    return jsonResponse({ ok: false, error: 'JSON 內容無法解析' });
  }

  var isPatchMode = parsed.mode === 'patch';
  var replaceCatalog = null;
  var replaceEncoded = null;

  if (isPatchMode) {
    var patchErr = validatePatchPayload(parsed.patch);
    if (patchErr) {
      return jsonResponse({ ok: false, error: patchErr });
    }
  } else {
    var validationError = validateCatalogStructure(parsed);
    if (validationError) {
      return jsonResponse({ ok: false, error: validationError });
    }
    replaceCatalog = {
      version: 1,
      templates: parsed.templates,
      shapeDecos: parsed.shapeDecos,
    };
    var encodedRes = encodeCatalogAndCheckSize(replaceCatalog);
    if (!encodedRes.ok) {
      return jsonResponse({ ok: false, error: encodedRes.error });
    }
    replaceEncoded = encodedRes.encodedContent;
  }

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
    // Patch 模式若遇外部直接 git push 造成 409，在鎖內重讀最新目錄並自動重試一次
    var maxAttempts = isPatchMode ? 2 : 1;

    for (var attempt = 0; attempt < maxAttempts; attempt++) {
      var meta = fetchRemoteCatalogMeta(apiUrl, headers, isPatchMode);
      if (!meta.ok) {
        return jsonResponse({ ok: false, error: meta.error });
      }
      var remoteSha = meta.sha;

      var finalCatalog = replaceCatalog;
      var encodedContent = replaceEncoded;
      var recreatedLabels = [];

      if (isPatchMode) {
        var remoteCatalog = { version: 1, templates: [], shapeDecos: [] };
        if (remoteSha !== null) {
          var parsedRemote = safeParseJson(meta.text);
          if (!parsedRemote || validateCatalogStructure(parsedRemote)) {
            return jsonResponse({ ok: false, error: '線上 catalog.json 結構異常，無法套用增量更新' });
          }
          remoteCatalog = parsedRemote;
        }
        var merged = applyCatalogPatchOnServer(remoteCatalog, parsed.patch);
        finalCatalog = merged.catalog;
        recreatedLabels = merged.recreatedLabels;
        var mergedErr = validateCatalogStructure(finalCatalog);
        if (mergedErr) {
          return jsonResponse({ ok: false, error: '合併後目錄無效：' + mergedErr });
        }
        var mergedEncoded = encodeCatalogAndCheckSize(finalCatalog);
        if (!mergedEncoded.ok) {
          return jsonResponse({ ok: false, error: mergedEncoded.error });
        }
        encodedContent = mergedEncoded.encodedContent;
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

      if (code === 409 && attempt + 1 < maxAttempts) {
        continue;
      }
      if (code === 409) {
        return jsonResponse({
          ok: false,
          error: '發布衝突 (409)：線上 catalog.json 剛被外部變更更新，請稍後再試。',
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
        catalog: finalCatalog,
        recreatedLabels: recreatedLabels,
      });
    }

    return jsonResponse({ ok: false, error: '發布失敗，請稍後再試' });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    if (locked) lock.releaseLock();
  }
}
