// ==UserScript==
// @name         Private GitHub file fetcher
// @namespace    local.private-github-file-fetcher
// @version      1.0.0
// @description  Fetch a private GitHub file with a fine-grained PAT
// @match        https://example.com/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @connect      api.github.com
// @connect      raw.githubusercontent.com
// @noframes
// ==/UserScript==

(() => {
  "use strict";

  const CONFIG = {
    owner: "YOUR_GITHUB_OWNER",
    repo: "YOUR_PRIVATE_REPOSITORY",
    path: "scripts/my-script.user.js",
    ref: "main",

    // Recommended: false. The Contents API is GitHub's documented,
    // PAT-authenticated way to obtain raw file contents.
    // Set to true only to test a direct raw.githubusercontent.com URL.
    useRawUrl: false,

    // Optional quick-test override. Prefer the menu command below so the
    // token is not written into the script source.
    token: ""
  };

  const TOKEN_KEY = `private-github-pat:${CONFIG.owner}/${CONFIG.repo}`;

  function getToken() {
    return CONFIG.token.trim() || GM_getValue(TOKEN_KEY, "").trim();
  }

  function setToken() {
    const entered = prompt(
      "Paste a fine-grained GitHub PAT with Contents: Read access.\n" +
      "Leave blank and press OK to remove the saved token."
    );

    if (entered === null) return;

    GM_setValue(TOKEN_KEY, entered.trim());
    console.log(
      "[Private GitHub] Token updated for",
      `${CONFIG.owner}/${CONFIG.repo}`
    );
  }

  GM_registerMenuCommand("Set GitHub PAT for this repository", setToken);

  function encodedPath() {
    return CONFIG.path
      .split("/")
      .filter(Boolean)
      .map(encodeURIComponent)
      .join("/");
  }

  function getUrl() {
    const owner = encodeURIComponent(CONFIG.owner);
    const repo = encodeURIComponent(CONFIG.repo);
    const path = encodedPath();
    const ref = encodeURIComponent(CONFIG.ref);

    if (CONFIG.useRawUrl) {
      return `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${path}`;
    }

    return `https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${ref}`;
  }

  function decodeBase64Utf8(value) {
    const binary = atob(value.replace(/\s/g, ""));
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }

  function getFileText(response) {
    const text = response.responseText;

    // Depending on the Accept header/API behavior, GitHub may return either
    // raw contents or its normal JSON representation. Handle both.
    try {
      const data = JSON.parse(text);

      if (
        data &&
        data.type === "file" &&
        data.encoding === "base64" &&
        typeof data.content === "string"
      ) {
        return decodeBase64Utf8(data.content);
      }
    } catch {
      // The response is raw text, not JSON.
    }

    return text;
  }

  function onFileFetched(fileText) {
    // Replace this function with your own processing.
    // This template deliberately does not eval() remote code or replace the
    // installed Tampermonkey script.
    const versionMatch = fileText.match(/^\s*\/\/\s*@version\s+(.+?)\s*$/m);

    console.log(
      "[Private GitHub] Remote @version:",
      versionMatch ? versionMatch[1] : "not found"
    );
    console.log("[Private GitHub] File contents:", fileText);
  }

  function fetchFile() {
    if (
      CONFIG.owner === "YOUR_GITHUB_OWNER" ||
      CONFIG.repo === "YOUR_PRIVATE_REPOSITORY"
    ) {
      console.warn("[Private GitHub] Edit CONFIG.owner and CONFIG.repo first.");
      return;
    }

    const token = getToken();

    if (!token) {
      console.warn(
        "[Private GitHub] No token configured. Use the Tampermonkey menu command" +
        " 'Set GitHub PAT for this repository' or fill CONFIG.token."
      );
      return;
    }

    GM_xmlhttpRequest({
      method: "GET",
      url: getUrl(),
      headers: {
        "Authorization": `Bearer ${token}`,
        "Accept": "application/vnd.github.raw+json",
        "X-GitHub-Api-Version": "2022-11-28"
      },
      timeout: 20000,
      onload: response => {
        if (response.status !== 200) {
          console.error(
            `[Private GitHub] HTTP ${response.status}`,
            response.responseText
          );

          if (CONFIG.useRawUrl && response.status === 404) {
            console.error(
              "[Private GitHub] The direct raw URL failed. Set " +
              "CONFIG.useRawUrl to false to use the documented Contents API."
            );
          }

          return;
        }

        onFileFetched(getFileText(response));
      },
      onerror: error => {
        console.error("[Private GitHub] Request failed:", error);
      },
      ontimeout: () => {
        console.error("[Private GitHub] Request timed out.");
      }
    });
  }

  fetchFile();
})();
