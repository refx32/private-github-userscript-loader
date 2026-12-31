// ==UserScript==
// @name         Private GitHub userscript loader
// @namespace    local.private-github-file-fetcher
// @version      2.1.0
// @description  Fetch and execute a private GitHub userscript with a fine-grained PAT
// @match        https://example.com/*
// @run-at       document-end
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @connect      api.github.com
// @connect      raw.githubusercontent.com
// @noframes
// Remote metadata is ignored. Add required permissions to this loader.
// ==/UserScript==

(() => {
  // Keep non-strict so evaluated code keeps its original sloppy-mode behavior
  // unless the remote file declares "use strict" itself.
  const CONFIG = {
    owner: "YOUR_GITHUB_OWNER",
    repo: "YOUR_PRIVATE_REPOSITORY",
    path: "scripts/my-script.user.js",
    ref: "main",

    // WARNING: executes the downloaded code on every page matched above.
    // Only enable this for a repository you control.
    executeRemote: true,

    // Optional: require an exact remote @name before executing, or "" to skip.
    expectedRemoteName: "",

    // If the remote script synchronously assigns document.onreadystatechange
    // after the current state's event fired, replay that current state once.
    replayReadyState: true,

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

  function getMetadataValue(fileText, key) {
    const match = fileText.match(
      new RegExp(`^\\s*//\\s*@${key}\\s+(.+?)\\s*$`, "m")
    );
    return match ? match[1] : "";
  }

  function replayCurrentReadyState(previousHandler) {
    if (!CONFIG.replayReadyState || document.readyState === "loading") {
      return;
    }

    const remoteHandler = document.onreadystatechange;

    if (
      typeof remoteHandler !== "function" ||
      remoteHandler === previousHandler
    ) {
      return;
    }

    let lastState = null;
    const wrappedHandler = function (event) {
      if (document.readyState === lastState) return;
      lastState = document.readyState;
      return remoteHandler.call(this, event);
    };

    document.onreadystatechange = wrappedHandler;

    // Call only the remote handler, rather than dispatching a document event
    // that would also duplicate notifications for other scripts' listeners.
    const event = new Event("readystatechange");

    try {
      Object.defineProperties(event, {
        target: { value: document },
        currentTarget: { value: document }
      });
    } catch {
      // Some browsers expose non-configurable event properties.
    }

    wrappedHandler.call(document, event);
  }

  function onFileFetched(fileText) {
    const hasMetadataBlock =
      /^\s*\/\/\s*==UserScript==/m.test(fileText) &&
      /^\s*\/\/\s*==\/UserScript==/m.test(fileText);

    if (!hasMetadataBlock) {
      throw new Error(
        "Refusing to execute a response without a userscript metadata block."
      );
    }

    const remoteName = getMetadataValue(fileText, "name");
    const remoteVersion = getMetadataValue(fileText, "version");

    if (
      CONFIG.expectedRemoteName &&
      remoteName !== CONFIG.expectedRemoteName
    ) {
      throw new Error(
        `Remote @name "${remoteName}" does not match expected ` +
        `"${CONFIG.expectedRemoteName}".`
      );
    }

    console.log(
      `[Private GitHub] Remote script: "${remoteName || "unnamed script"}"` +
      `${remoteVersion ? `, version ${remoteVersion}` : ""}`
    );

    if (!CONFIG.executeRemote) {
      console.log("[Private GitHub] Execution is disabled by CONFIG.executeRemote.");
      return;
    }

    // Direct eval preserves access to the loader's Tampermonkey sandbox and
    // GM_* bindings. The function wrapper avoids top-level var collisions.
    // Remote metadata tags are comments here; Tampermonkey does not process them.
    const previousReadyStateHandler = document.onreadystatechange;
    const source = `(function () {\n${fileText}\n}).call(this);`;
    eval(`${source}\n//# sourceURL=${getUrl()}`);
    replayCurrentReadyState(previousReadyStateHandler);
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

        try {
          onFileFetched(getFileText(response));
        } catch (error) {
          console.error("[Private GitHub] Could not execute remote script:", error);
        }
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
