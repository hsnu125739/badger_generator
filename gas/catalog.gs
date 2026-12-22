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

function doGet() {
  return jsonResponse({
    ok: true,
    target: GITHUB_OWNER + '/' + GITHUB_REPO + '/' + TARGET_PATH,
    tokenConfigured: Boolean(PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN')),
  });
}

function doPost(e) {
  try {
    var token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
    if (!token) {
      return jsonResponse({ ok: false, error: 'GAS 尚未設定指令碼屬性 GITHUB_TOKEN' });
    }
    var raw = e && e.postData && e.postData.contents ? String(e.postData.contents) : '';
    if (!raw || raw.length > MAX_PAYLOAD_BYTES) {
      return jsonResponse({ ok: false, error: '內容為空或超過 2MB 大小上限' });
    }

    var parsed = JSON.parse(raw);
    if (
      !parsed ||
      parsed.version !== 1 ||
      !Array.isArray(parsed.templates) ||
      !Array.isArray(parsed.shapeDecos)
    ) {
      return jsonResponse({ ok: false, error: 'JSON 結構無效（必須含 version:1、templates、shapeDecos）' });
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

    var apiUrl =
      'https://api.github.com/repos/' +
      GITHUB_OWNER +
      '/' +
      GITHUB_REPO +
      '/contents/' +
      TARGET_PATH;
    var headers = {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };

    // 讀取現有檔案 sha（若檔案尚未存在則直接建立）
    var sha = null;
    var getRes = UrlFetchApp.fetch(apiUrl + '?ref=' + GITHUB_BRANCH, {
      method: 'get',
      headers: headers,
      muteHttpExceptions: true,
    });
    if (getRes.getResponseCode() === 200) {
      sha = JSON.parse(getRes.getContentText()).sha;
    }

    var payload = {
      message: '透過管理模式更新 public/catalog.json',
      branch: GITHUB_BRANCH,
      content: Utilities.base64Encode(Utilities.newBlob(cleanJson, 'application/json', 'catalog.json').getBytes()),
    };
    if (sha) payload.sha = sha;

    var putRes = UrlFetchApp.fetch(apiUrl, {
      method: 'put',
      contentType: 'application/json',
      headers: headers,
      payload: JSON.stringify(payload),
      muteHttpExceptions: true,
    });
    var code = putRes.getResponseCode();
    var body = JSON.parse(putRes.getContentText());
    if (code !== 200 && code !== 201) {
      return jsonResponse({
        ok: false,
        error: 'GitHub API 失敗 (' + code + ')：' + (body.message || '未知錯誤'),
      });
    }

    return jsonResponse({
      ok: true,
      commitUrl: body.commit && body.commit.html_url ? body.commit.html_url : '',
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
