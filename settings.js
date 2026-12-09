if (new URLSearchParams(location.search).has("embed")) document.body.classList.add("embedded");

const $ = (id) => document.getElementById(id);
const defaults = {
  background_key: "default",
  background_path: null,
  startup_apps: ["welcome"],
  pinned_apps: ["ai", "write", "code", "research", "files", "link", "settings", "account", "store", "admin"],
  desktop_positions: {}
};
let client = null;
let userId = null;
let ready = false;
let initPromise = null;
let saveQueue = Promise.resolve();
let saveRevision = 0;
let prefs = structuredClone(defaults);
let savedPrefs = structuredClone(defaults);

const checks = (id) => [...$(id).querySelectorAll('input[type="checkbox"]')];
const getChecks = (id) => checks(id).filter((input) => input.checked).map((input) => input.value);
const setChecks = (id, values) => checks(id).forEach((input) => { input.checked = values.includes(input.value); });

function setStatus(message, error = false) {
  $("saveStatus").textContent = message;
  $("saveStatus").classList.toggle("danger", error);
}

function setControlsEnabled(enabled) {
  ready = enabled;
  document.querySelectorAll("input, button").forEach((element) => {
    if (element.id === "resetPositions" || element.classList.contains("swatch") || element.type === "checkbox" || element.type === "file") {
      element.disabled = !enabled;
    }
  });
}

function applySavedPrefs() {
  prefs = structuredClone(savedPrefs);
  setChecks("startupChecks", prefs.startup_apps || []);
  setChecks("pinnedChecks", prefs.pinned_apps || []);
  document.querySelectorAll(".swatch").forEach((button) => button.classList.toggle("active", button.dataset.bg === prefs.background_key));
  const preview = $("wallpaperPreview");
  preview.hidden = !prefs.background_path;
  if (prefs.background_path) preview.src = client.storage.from("han-user-assets").getPublicUrl(prefs.background_path).data.publicUrl;
  $("backgroundStatus").textContent = prefs.background_path ? "Custom image is active." : "Preset: " + prefs.background_key;
}

async function waitForClient() {
  for (let i = 0; i < 60 && !window.rangersSupabase; i++) await new Promise((resolve) => setTimeout(resolve, 100));
  client = window.rangersSupabase;
  if (!client) throw new Error("Account connection did not load. Refresh and try again.");
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  if (!data.session) throw new Error("Sign in to sync desktop settings across devices.");
  userId = data.session.user.id;
}

function savePrefs() {
  if (!ready || !client || !userId) throw new Error("Settings are still loading. Wait a moment and try again.");
  prefs.startup_apps = getChecks("startupChecks");
  prefs.pinned_apps = getChecks("pinnedChecks");
  const snapshot = structuredClone(prefs);
  const revision = ++saveRevision;
  setStatus("Saving changes…");
  const task = saveQueue.catch(() => {}).then(() => client.from("han_desktop_preferences").upsert({
    ...snapshot,
    user_id: userId,
    updated_at: new Date().toISOString()
  }, { onConflict: "user_id" }));
  saveQueue = task;
  return task.then(({ error }) => {
    if (error) throw error;
    savedPrefs = snapshot;
    if (revision === saveRevision) setStatus("Saved and synced to your account.");
    parent.postMessage({ type: "han-desktop-preferences" }, location.origin);
  }).catch((error) => {
    if (revision === saveRevision) {
      applySavedPrefs();
      setStatus(error.message || "Could not save your preferences.", true);
    }
    throw error;
  });
}

function init() {
  if (initPromise) return initPromise;
  setControlsEnabled(false);
  initPromise = (async () => {
    await waitForClient();
    const result = await client.from("han_desktop_preferences").select("*").eq("user_id", userId).maybeSingle();
    if (result.error) throw result.error;
    if (result.data) {
      prefs = { ...structuredClone(defaults), ...result.data };
    } else {
      const inserted = await client.from("han_desktop_preferences").insert({ user_id: userId });
      if (inserted.error && inserted.error.code !== "23505") throw inserted.error;
      if (inserted.error?.code === "23505") {
        const retry = await client.from("han_desktop_preferences").select("*").eq("user_id", userId).maybeSingle();
        if (retry.error) throw retry.error;
        prefs = { ...structuredClone(defaults), ...retry.data };
      }
    }
    savedPrefs = structuredClone(prefs);
    applySavedPrefs();
    $("loginPrompt").hidden = true;
    setControlsEnabled(true);
    setStatus("Synced with your Han account.");
  })().catch((error) => {
    $("loginPrompt").hidden = !/sign in/i.test(error.message || "");
    setStatus(error.message || "Could not load your preferences.", true);
  }).finally(() => { initPromise = null; });
  return initPromise;
}

document.querySelectorAll(".swatch").forEach((button) => button.addEventListener("click", async () => {
  if (!ready) return;
  prefs.background_key = button.dataset.bg;
  prefs.background_path = null;
  document.querySelectorAll(".swatch").forEach((item) => item.classList.toggle("active", item === button));
  $("wallpaperPreview").hidden = true;
  $("backgroundStatus").textContent = "Preset: " + prefs.background_key;
  try { await savePrefs(); } catch {}
}));

["startupChecks", "pinnedChecks"].forEach((id) => $(id).addEventListener("change", () => {
  savePrefs().catch(() => {});
}));

$("wallpaperFile").addEventListener("change", async (event) => {
  if (!ready) return;
  const file = event.target.files?.[0];
  if (!file) return;
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) {
    setStatus("Choose a JPG, PNG, or WebP image under 10 MB.", true);
    return;
  }
  let uploadedPath = null;
  let uploadComplete = false;
  try {
    setStatus("Uploading background…");
    const extension = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
    uploadedPath = userId + "/wallpapers/" + Date.now() + "." + extension;
    const { error } = await client.storage.from("han-user-assets").upload(uploadedPath, file, {
      upsert: false,
      contentType: file.type,
      cacheControl: "3600"
    });
    if (error) throw new Error("Wallpaper upload failed: " + error.message);
    uploadComplete = true;
    prefs.background_path = uploadedPath;
    prefs.background_key = "custom";
    await savePrefs();
    const url = client.storage.from("han-user-assets").getPublicUrl(uploadedPath).data.publicUrl + "?v=" + Date.now();
    $("wallpaperPreview").src = url;
    $("wallpaperPreview").hidden = false;
    $("backgroundStatus").textContent = "Custom background uploaded and synced.";
  } catch (error) {
    if (uploadedPath && uploadComplete) await client.storage.from("han-user-assets").remove([uploadedPath]).catch(() => {});
    $("backgroundStatus").textContent = error.message || "Upload failed.";
    setStatus(error.message || "Upload failed. Confirm the desktop migration has been run and you are signed in.", true);
  }
});

$("resetPositions").addEventListener("click", async () => {
  if (!ready) return;
  prefs.desktop_positions = {};
  try {
    await savePrefs();
    setStatus("Icon positions reset and synced. The desktop is updated now.");
  } catch {}
});

window.addEventListener("rangers-auth-state", () => {
  if (!window.rangersSupabase) return;
  window.rangersSupabase.auth.getSession().then(({ data }) => {
    if (!data?.session) {
      setControlsEnabled(false);
      $("loginPrompt").hidden = false;
      setStatus("You were signed out. Sign in again to save Settings.", true);
    } else if (!ready) {
      init();
    }
  }).catch((error) => setStatus(error.message || "Could not check your account session.", true));
});
window.addEventListener("load", init);
