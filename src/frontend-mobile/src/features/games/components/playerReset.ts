// Game sites (NYT) keep today's result in the phone's web storage, which every Breakly account on the phone shares.
// Before a game page loads, this script checks whose page storage it is; when a different Breakly user (or the guest)
// opens it, the site's localStorage, sessionStorage and readable cookies are wiped so that person starts fresh.
// The same person keeps their in-progress puzzle. HttpOnly cookies (such as an NYT sign-in) cannot be reached from here.

/** Short, non-reversible tag for whoever is using the app, so the game site never sees the Breakly user id. */
export function playerTag(userId: string | null | undefined): string {
  if (!userId) return "guest";
  let h = 0x811c9dc5; // FNV-1a, 32-bit
  for (let i = 0; i < userId.length; i++) {
    h ^= userId.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `u${h.toString(36)}`;
}

/** Runs at document start on the game's own site; a site never used through Breakly before is also wiped once. */
export function playerResetScript(tag: string): string {
  return `(function () {
  try {
    var KEY = "__breaklyPlayer", TAG = ${JSON.stringify(tag)};
    if (window.localStorage.getItem(KEY) === TAG) return;
    window.localStorage.clear();
    try { window.sessionStorage.clear(); } catch (e) {}
    var gone = "=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
    var parts = location.hostname.split(".");
    document.cookie.split(";").forEach(function (c) {
      var name = c.split("=")[0].trim();
      if (!name) return;
      document.cookie = name + gone;
      for (var i = 0; i < parts.length - 1; i++) document.cookie = name + gone + "; domain=." + parts.slice(i).join(".");
    });
    window.localStorage.setItem(KEY, TAG);
  } catch (e) {}
})();
true;`;
}
