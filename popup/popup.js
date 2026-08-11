document.getElementById("open-panel")?.addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({
    active: true,
    currentWindow: true,
    url: ["https://soundcloud.com/*", "https://m.soundcloud.com/*"],
  });
  if (!tab?.id) {
    alert("Откройте вкладку soundcloud.com");
    return;
  }
  await chrome.tabs.sendMessage(tab.id, { type: "HS_TOGGLE_PANEL" });
  window.close();
});
