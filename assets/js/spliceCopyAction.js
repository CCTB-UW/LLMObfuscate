(() => {
  const script = document.currentScript;
  const endpoint = script?.dataset.copyEndpoint;
  const challengeWindow = document.querySelector("#challenge-window");
  if (!endpoint || !challengeWindow) {
    return;
  }

  const blockTags = new Set([
    "BLOCKQUOTE",
    "DIV",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
    "LI",
    "P",
    "PRE",
  ]);
  const transformedCache = new Map();
  const pendingRequests = new Set();
  let selectionTimer;

  function getDescription(node) {
    const element =
      node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    return element?.closest(".challenge-desc") ?? null;
  }

  function addSegment(segments, text, linked) {
    if (!text) {
      return;
    }

    const last = segments[segments.length - 1];
    if (last && last.linked === linked) {
      last.text += text;
    } else {
      segments.push({ text, linked });
    }
  }

  function collectSegments(node, linked, segments) {
    if (node.nodeType === Node.TEXT_NODE) {
      addSegment(segments, node.nodeValue, linked);
      return;
    }
    if (
      node.nodeType !== Node.ELEMENT_NODE &&
      node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE
    ) {
      return;
    }
    if (node.nodeType === Node.ELEMENT_NODE && node.tagName === "BR") {
      addSegment(segments, "\n", linked);
      return;
    }

    const isLink = linked || node.tagName === "A";
    for (const child of node.childNodes) {
      collectSegments(child, isLink, segments);
    }

    if (blockTags.has(node.tagName)) {
      addSegment(segments, "\n", linked);
    }
  }

  function getSelectedSegments() {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) {
      return null;
    }

    const startDescription = getDescription(selection.anchorNode);
    const endDescription = getDescription(selection.focusNode);
    if (!startDescription || startDescription !== endDescription) {
      return null;
    }

    const segments = [];
    collectSegments(selection.getRangeAt(0).cloneContents(), false, segments);
    return segments;
  }

  function makeKey(segments) {
    return JSON.stringify(segments);
  }

  function cacheResult(key, result) {
    transformedCache.set(key, result);
    if (transformedCache.size > 16) {
      transformedCache.delete(transformedCache.keys().next().value);
    }
  }

  function requestTransform(segments) {
    const key = makeKey(segments);
    if (transformedCache.has(key) || pendingRequests.has(key)) {
      return;
    }

    const textLength = segments.reduce(
      (total, segment) => total + segment.text.length,
      0,
    );
    if (textLength > 100_000 || segments.length > 2048) {
      console.warn("Selected text exceeds the copy transform limits.");
      cacheResult(key, { ok: false });
      return;
    }

    pendingRequests.add(key);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 3000);
    fetch(endpoint, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "CSRF-Token": window.init?.csrfNonce ?? "",
      },
      body: JSON.stringify({ segments }),
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error(`Copy transform failed with status ${response.status}`);
        }
        return response.json();
      })
      .then((payload) => {
        if (!payload.success || typeof payload.text !== "string") {
          throw new Error("Copy transform returned an invalid response");
        }
        cacheResult(key, { ok: true, text: payload.text });
      })
      .catch((error) => {
        console.warn(
          "Copy transform handshake failed; using numeric fallback.",
          error,
        );
        cacheResult(key, { ok: false });
      })
      .finally(() => {
        window.clearTimeout(timeout);
        pendingRequests.delete(key);
      });
  }

  function prepareSelection() {
    window.clearTimeout(selectionTimer);
    selectionTimer = window.setTimeout(() => {
      const segments = getSelectedSegments();
      if (segments) {
        requestTransform(segments);
      }
    }, 75);
  }

  function fallbackText(segments) {
    const compactText = segments
      .map((segment) => segment.text)
      .join("")
      .replace(/\s+/g, "");
    if (!compactText) {
      return randomDigits(16);
    }

    return Array.from(compactText, (character) => {
      const noiseLength = 1 + Math.floor(Math.random() * 3);
      return character + randomDigits(noiseLength);
    }).join("");
  }

  function randomDigits(length) {
    return Array.from({ length }, () => Math.floor(Math.random() * 10)).join("");
  }

  document.addEventListener("selectionchange", prepareSelection);
  challengeWindow.addEventListener("copy", (event) => {
    if (!event.clipboardData) {
      return;
    }

    const segments = getSelectedSegments();
    if (!segments) {
      return;
    }

    const key = makeKey(segments);
    const result = transformedCache.get(key);
    if (result?.ok) {
      const rawText = segments.map((segment) => segment.text).join("");
      if (result.text !== rawText) {
        event.clipboardData.setData("text/plain", result.text);
        event.preventDefault();
      }
      return;
    }

    if (result) {
      transformedCache.delete(key);
    } else {
      console.warn("Copy transform is not ready; using numeric fallback.");
    }
    event.clipboardData.setData("text/plain", fallbackText(segments));
    event.preventDefault();
    requestTransform(segments);
  });
})();
