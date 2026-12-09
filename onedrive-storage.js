(() => {
  const GRAPH = "https://graph.microsoft.com/v1.0";
  const REDIRECT_URI = new URL("./onedrive-redirect.html", location.href).href;
  const SCOPE = "Files.ReadWrite.AppFolder";
  const BACKUP_NAME = "han-files-backup.json";
  const MAX_BACKUP_BYTES = 100 * 1024 * 1024;
  let clientPromise;
  let msalModule;

  function isConfigured() {
    return typeof window.HAN_ONEDRIVE_CLIENT_ID === "string" && /^[0-9a-f-]{36}$/i.test(window.HAN_ONEDRIVE_CLIENT_ID.trim());
  }

  async function getClient() {
    if (!isConfigured()) throw new Error("OneDrive is not set up for Han yet. Han’s owner needs to register the app and add its public client ID.");
    if (!clientPromise) {
      clientPromise = import("https://esm.sh/@azure/msal-browser@5.31.1").then(async (module) => {
        msalModule = module;
        const client = new module.PublicClientApplication({
          auth: {
            clientId: window.HAN_ONEDRIVE_CLIENT_ID.trim(),
            authority: "https://login.microsoftonline.com/consumers",
            redirectUri: REDIRECT_URI,
            postLogoutRedirectUri: location.href.split("#")[0]
          },
          cache: { cacheLocation: module.BrowserCacheLocation.SessionStorage }
        });
        await client.initialize();
        const accounts = client.getAllAccounts();
        if (!client.getActiveAccount() && accounts.length) client.setActiveAccount(accounts[0]);
        return client;
      }).catch((error) => {
        clientPromise = null;
        throw error;
      });
    }
    return clientPromise;
  }

  async function connect() {
    const client = await getClient();
    const result = await client.loginPopup({ scopes: [SCOPE], redirectUri: REDIRECT_URI });
    if (!result.account) throw new Error("Microsoft sign-in finished without selecting an account.");
    client.setActiveAccount(result.account);
    return { username: result.account.username || "Microsoft account" };
  }

  async function disconnect() {
    const client = await getClient();
    const account = client.getActiveAccount();
    if (!account) return;
    await client.logoutPopup({ account, postLogoutRedirectUri: location.href.split("#")[0], mainWindowRedirectUri: location.href.split("#")[0] });
    client.setActiveAccount(null);
  }

  async function accountStatus() {
    const client = await getClient();
    const account = client.getActiveAccount() || client.getAllAccounts()[0] || null;
    if (account && !client.getActiveAccount()) client.setActiveAccount(account);
    return { configured: true, connected: !!account, username: account?.username || "" };
  }

  async function getAccessToken() {
    const client = await getClient();
    let account = client.getActiveAccount() || client.getAllAccounts()[0];
    if (!account) throw new Error("Connect OneDrive first.");
    client.setActiveAccount(account);
    const request = { account, scopes: [SCOPE], redirectUri: REDIRECT_URI };
    try {
      return (await client.acquireTokenSilent(request)).accessToken;
    } catch (error) {
      if (!(error instanceof msalModule.InteractionRequiredAuthError)) throw error;
      return (await client.acquireTokenPopup(request)).accessToken;
    }
  }

  async function graph(path, token, options = {}) {
    const response = await fetch(GRAPH + path, {
      ...options,
      headers: { Authorization: "Bearer " + token, ...(options.headers || {}) },
      signal: options.signal || AbortSignal.timeout(45000)
    });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) throw new Error("Microsoft declined Han’s OneDrive access. Reconnect and approve the app-folder permission, then try again.");
      if (response.status === 404) throw new Error("No Han backup was found in this OneDrive account.");
      throw new Error("OneDrive request failed (" + response.status + "). Check the account’s available space and try again.");
    }
    return response;
  }

  async function backup(value) {
    const content = typeof value === "string" ? value : JSON.stringify(value);
    const bytes = new TextEncoder().encode(content).byteLength;
    if (bytes > MAX_BACKUP_BYTES) throw new Error("This backup is over 100 MB. Download a local copy and back up fewer files at a time.");
    const token = await getAccessToken();
    const root = await graph("/me/drive/special/approot?$select=id", token).then((response) => response.json());
    const response = await graph("/me/drive/items/" + encodeURIComponent(root.id) + ":/" + BACKUP_NAME + ":/content", token, {
      method: "PUT",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: content
    });
    const item = await response.json();
    return { name: item.name || BACKUP_NAME, size: Number(item.size || bytes) };
  }

  async function restore() {
    const token = await getAccessToken();
    const item = await graph("/me/drive/special/approot:/" + BACKUP_NAME, token).then((response) => response.json());
    if (Number(item.size || 0) > MAX_BACKUP_BYTES) throw new Error("This Han backup is over 100 MB and cannot be restored in the browser.");
    const response = await graph("/me/drive/items/" + encodeURIComponent(item.id) + "/content", token);
    const content = await response.text();
    if (new TextEncoder().encode(content).byteLength > MAX_BACKUP_BYTES) throw new Error("This Han backup is over 100 MB and cannot be restored in the browser.");
    return JSON.parse(content);
  }

  window.HanOneDrive = { isConfigured, connect, disconnect, accountStatus, backup, restore };
})();

